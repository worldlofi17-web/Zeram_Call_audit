"use client";

import { useSyncExternalStore } from "react";

const THEME_SCRIPT = `try{var t=localStorage.getItem('ap-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}`;

const subscribe = () => () => {};
const getClientSnapshot = () => false;
const getServerSnapshot = () => true;

export function ThemeScript() {
  const renderScript = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  if (!renderScript) return null;
  return <script id="ap-theme" dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
