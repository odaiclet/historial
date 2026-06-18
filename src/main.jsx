import React from "react";
import ReactDOM from "react-dom/client";
import Historial from "./Historial.jsx";
import { AuthProvider } from "./AuthProvider.jsx";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode><AuthProvider><Historial /></AuthProvider></React.StrictMode>
);
