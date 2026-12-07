import { createRoot } from "react-dom/client";
import { Game } from "./game/Game";
import { App } from "./ui/App";
import "./ui/styles.css";

const game = new Game(document.getElementById("game") as HTMLCanvasElement);
createRoot(document.getElementById("root")!).render(<App game={game} />);
game.init();
