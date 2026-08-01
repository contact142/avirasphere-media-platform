import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@avirasphere/spin-viewer/styles.css";
import { App } from "./App";
import { studioBrand } from "./config/branding";
import "./styles.css";

const root = document.getElementById("root");
document.title = studioBrand.fullName;
document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute("content", `${studioBrand.fullName} creates, publishes, and manages immersive tours and interactive spins.`);

if (!root) {
  throw new Error("Application root was not found");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
