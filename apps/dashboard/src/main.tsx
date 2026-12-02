// SPDX-License-Identifier: AGPL-3.0-only
import { neutral, toCss } from "@hypedesk/theme-kit";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./app.css";

const theme = document.createElement("style");
theme.textContent = toCss(neutral);
document.head.append(theme);

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
