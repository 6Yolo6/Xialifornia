import { surfaceMaps } from "../city/materials";
import { poseWalk, type PersonRig } from "./models";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type AvatarMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

// Only the rigid, untextured leaves of player_avatar can share this shader.
function isRigidPart(node: THREE.Object3D): node is AvatarMesh {
  if (!(node instanceof THREE.Mesh) || node.constructor !== THREE.Mesh || !node.visible || node.children.length) return false;
  const { geometry, material } = node;
  return !node.morphTargetInfluences && node.castShadow && node.receiveShadow
    && geometry.index !== null && geometry.hasAttribute("position") && geometry.hasAttribute("normal")
    && Object.keys(geometry.attributes).every(name => ["position", "normal", "color"].includes(name))
    && material.type === "MeshStandardMaterial" && material.side === THREE.FrontSide
    && !material.transparent && (!material.vertexColors || geometry.hasAttribute("color")) && !material.flatShading && material.emissive.getHex() === 0
    && !Object.values(material).some(value => value instanceof THREE.Texture);
}

function partGeometry(mesh: AvatarMesh) {
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrix);
  const count = geometry.attributes.position.count;
  const tint = mesh.material.vertexColors ? geometry.getAttribute("color") : undefined;
  const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const surface = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const fabric = /^avatar_(jacket|tee|cap|backpack|pants)$/.test(mesh.material.name);
  const { color, roughness, metalness } = mesh.material;
  for (let i = 0; i < count; i++) {
    if (tint) colors.setXYZ(i, color.r * tint.getX(i), color.g * tint.getY(i), color.b * tint.getZ(i));
    else colors.setXYZ(i, color.r, color.g, color.b);
    surface.setXYZ(i, roughness, metalness, Number(fabric));
  }
  geometry.deleteAttribute("color");
  geometry.setAttribute("partColor", colors);
  geometry.setAttribute("partSurface", surface);
  return geometry;
}

// Interpolate baked tint across the surface, keeping material parameters constant per face.
function avatarMaterial() {
  const material = new THREE.MeshStandardMaterial();
  const { diffuse, normal, ready } = surfaceMaps("cotton_jersey");
  material.addEventListener("dispose", () => {
    diffuse.value.dispose();
    normal.value.dispose();
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.weaveDiffuse = diffuse;
    shader.uniforms.weaveNormal = normal;
    shader.uniforms.weaveReady = ready;
    shader.vertexShader = `
      attribute vec3 partColor;
      attribute vec3 partSurface;
      out vec3 vWeavePosition;
      out vec3 vWeaveNormal;
      out vec3 vPartColor;
      flat out vec3 vPartSurface;
    ` + shader.vertexShader.replace("#include <color_vertex>", `
      vWeavePosition = position * 4.5;
      vWeaveNormal = normal;
      vPartColor = partColor;
      vPartSurface = partSurface;
    `);
    shader.fragmentShader = `
      in vec3 vPartColor;
      flat in vec3 vPartSurface;
      in vec3 vWeavePosition;
      in vec3 vWeaveNormal;
      uniform sampler2D weaveDiffuse, weaveNormal;
      uniform float weaveReady;
    ` + shader.fragmentShader
      .replace("#include <color_fragment>", `
        float cloth = vPartSurface.z * weaveReady;
        vec3 weight = pow(abs(vWeaveNormal), vec3(6.0));
        weight /= max(dot(weight, vec3(1.0)), 1e-6);
        float thread = dot(weight, vec3(texture2D(weaveDiffuse, vWeavePosition.zy).g,
                                        texture2D(weaveDiffuse, vWeavePosition.xz).g,
                                        texture2D(weaveDiffuse, vWeavePosition.xy).g));
        diffuseColor.rgb = vPartColor * mix(1.0, clamp(1.0 + (thread-0.67)*2.6, 0.36, 1.38), cloth);
      `)
      .replace("#include <normal_fragment_maps>", `
        #include <normal_fragment_maps>
        vec3 dx = dFdx(vWeavePosition);
        vec3 dy = dFdy(vWeavePosition);
        vec2 sx = texture2D(weaveNormal, vWeavePosition.zy).xy * 2.0 - 1.0;
        vec2 sy = texture2D(weaveNormal, vWeavePosition.xz).xy * 2.0 - 1.0;
        vec2 sz = texture2D(weaveNormal, vWeavePosition.xy).xy * 2.0 - 1.0;
        vec3 slope = weight.x * vec3(0,sx.y,sx.x) + weight.y * vec3(sy.x,0,sy.y) + weight.z * vec3(sz,0);
        vec3 across = cross(dFdy(-vViewPosition), normal);
        vec3 along = cross(normal, dFdx(-vViewPosition));
        float area = max(abs(dot(dFdx(-vViewPosition), across)), 1e-10);
        normal = normalize(normal + cloth * 0.14 * (dot(slope,dx) * across + dot(slope,dy) * along) / area);
      `)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vPartSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vPartSurface.y;");
  };
  return material;
}

function batchAvatar(pivots: THREE.Object3D[]) {
  // Without a material envMap, Three.js takes reflection intensity from the scene.
  const material = avatarMaterial();
  for (const pivot of pivots) {
    const parts = pivot.children.filter(isRigidPart);
    if (parts.length < 2) continue;
    const geometry = mergeGeometries(parts.map(partGeometry));
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    pivot.remove(...parts);
    pivot.add(mesh);
  }
}

// A continuous shirt follows the existing pose pivots, including reach scaling on both bikes.
function fitShirt({ body, armL, armR }: PersonRig) {
  const shirt = body.getObjectByName("Shirt");
  if (!(shirt instanceof THREE.Mesh) || !shirt.geometry.hasAttribute("uv1")) return;
  const geometry = shirt.geometry.clone();
  const weights = geometry.getAttribute("uv1");
  const position = geometry.getAttribute("position");
  const joints = new THREE.Uint16BufferAttribute(new Uint16Array(weights.count * 4), 4);
  const blend = new THREE.Float32BufferAttribute(new Float32Array(weights.count * 4), 4);
  for (let i = 0; i < weights.count; i++) {
    const sleeve = THREE.MathUtils.clamp(weights.getX(i), 0, 1);
    joints.setXYZW(i, 0, position.getX(i) < 0 ? 1 : 2, 0, 0);
    blend.setXYZW(i, 1 - sleeve, sleeve, 0, 0);
  }
  geometry.deleteAttribute("uv1");
  geometry.setAttribute("skinIndex", joints);
  geometry.setAttribute("skinWeight", blend);
  const bones = [body, armL, armR].map(pivot => {
    const bone = new THREE.Bone();
    pivot.add(bone);
    return bone;
  });
  // Fade the high-contrast print while retaining the garment's stitched normal map.
  shirt.material.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `
      #include <map_fragment>
      vec3 ink = diffuseColor.rgb;
      vec3 linen = vec3(0.046, 0.065, 0.083);
      diffuseColor.rgb = linen * (0.64 + 0.64 * sqrt(ink.g)) + 0.16 * ink;
    `);
  };
  const cloth = new THREE.SkinnedMesh(geometry, shirt.material);
  cloth.name = shirt.name;
  cloth.castShadow = cloth.receiveShadow = true;
  cloth.frustumCulled = false;
  body.remove(shirt);
  body.add(cloth);
  body.updateWorldMatrix(true, true);
  cloth.bind(new THREE.Skeleton(bones));
}

type BikeKind = "ebike" | "bicycle";
interface RidingPose {
  lean: number;
  armPitch: number;
  armScale: number;
  height: number;
  forward: number;
  LegL: [number, number, number];
  LegR: [number, number, number];
}

// Blender stores bike-specific knee shapes and the matching rigid transforms together.
export function prepareAvatar(rig: PersonRig) {
  const { body, legL, legR, armL, armR } = rig;
  const parts: THREE.Object3D[] = [body, legL, legR, armL, armR];
  const head = body.getObjectByName("HeadPivot");
  if (head) {
    parts.push(head);
    head.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const mat = node.material;
      if (mat.name === "avatar_Face") {
        mat.color.setRGB(0.86, 0.75, 0.69);
        mat.roughness = 0.65;
      }
      if (mat.name === "avatar_ShortHair" || mat.name === "avatar_Brows") {
        mat.alphaTest = 0.36;
        mat.transparent = false;
        mat.depthWrite = true;
      }
    });
  }
  const leftFoot = legL.getObjectByName("LegL_Foot");
  const rightFoot = legR.getObjectByName("LegR_Foot");
  if (leftFoot && rightFoot) parts.push(leftFoot, rightFoot);
  batchAvatar(parts);
  fitShirt(rig);

  const poses: Record<BikeKind, RidingPose> | undefined = body.userData.riding;
  const left = legL.getObjectByName("LegL_Pant") as THREE.Mesh | undefined;
  const right = legR.getObjectByName("LegR_Pant") as THREE.Mesh | undefined;
  if (!poses || !leftFoot || !rightFoot || !left || !right) return;
  for (const pant of [left, right]) {
    if (!pant.morphTargetInfluences || !pant.morphTargetDictionary) return;
    if (pant.morphTargetDictionary.ebike == null || pant.morphTargetDictionary.bicycle == null) return;
    pant.morphTargetInfluences.fill(0);
  }

  function bend(pant: THREE.Mesh, kind: BikeKind | null) {
    const weights = pant.morphTargetInfluences!;
    const indices = pant.morphTargetDictionary!;
    weights[indices.ebike] = Number(kind === "ebike");
    weights[indices.bicycle] = Number(kind === "bicycle");
  }

  let current: BikeKind | null = null;
  return (kind: BikeKind | null) => {
    if (kind === current) return;
    current = kind;
    bend(left, kind);
    bend(right, kind);
    const pose = kind && poses[kind];
    body.rotation.x = pose?.lean ?? 0;
    if (head) head.rotation.x = -body.rotation.x * 0.8;
    body.position.z = pose?.forward ?? 0;
    armL.scale.y = armR.scale.y = pose?.armScale ?? 1;
    if (!pose) {
      leftFoot.position.setScalar(0);
      rightFoot.position.setScalar(0);
      // Dismount may render before the next walking step, including during pause.
      poseWalk(rig, 0, 0);
      return;
    }
    leftFoot.position.fromArray(pose.LegL);
    rightFoot.position.fromArray(pose.LegR);
    body.position.y = pose.height;
    legL.rotation.x = legR.rotation.x = -pose.lean;
    armL.rotation.x = armR.rotation.x = pose.armPitch;
  };
}
