"use client";
import dynamic from "next/dynamic";

// react-leaflet touches window at import time, so RouteView can't be server-rendered
export default dynamic(() => import("./RouteView"), { ssr: false });
