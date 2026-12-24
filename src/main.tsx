import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { isAndroidApp } from "./lib/runtime";
import "./index.css";

if (isAndroidApp) document.documentElement.dataset.refindRuntime = "android";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
