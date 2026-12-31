import React from "react";
import {createRoot} from "react-dom/client";
import {OriginLabEntry} from "@/components/account/OriginLabEntry";
import "@/components/account/account-screen.css";
createRoot(document.getElementById("root")!).render(<OriginLabEntry uid="fixture-user" lang="ru"/>);
