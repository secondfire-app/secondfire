import {createRoot} from "react-dom/client";
import {i18n} from "@lingui/core";
import {I18nProvider} from "@lingui/react";
import {bootstrapI18n} from "./src/lib/locale/i18n";
import {DesktopUpdatesProvider,DesktopUpdateSection} from "./src/components/DesktopUpdates";
import "./src/styles.css";
document.documentElement.dataset.koalaPilot="true";
bootstrapI18n("it").then(async()=>{
  if (!window.rakazoDesktop) return;
  const state=await window.rakazoDesktop!.update.state();
  if (state.currentVersion==="0.44.1") localStorage.setItem("rehearsal","Alba");
  createRoot(document.querySelector("#root")!).render(
    <I18nProvider i18n={i18n}><div style={{maxWidth:680,margin:"10vh auto",padding:24}}>
      <h1 style={{fontSize:25,marginBottom:20}}>Secondfire · Prova locale</h1>
      <DesktopUpdatesProvider><DesktopUpdateSection /></DesktopUpdatesProvider>
      <p style={{marginTop:20}}>Profilo di prova: {localStorage.getItem("rehearsal") || "vuoto"}</p>
    </div></I18nProvider>);
});
const report=async()=>{
  if (!document.querySelector('[data-testid="desktop-update-settings"] button') || document.hidden) return;
  if (!window.rakazoDesktop) return;
  const state=await window.rakazoDesktop!.update.state();
  await fetch("/seen",{method:"POST",body:JSON.stringify({version:state.currentVersion,profile:localStorage.getItem("rehearsal"),phase:state.phase})});
};
setInterval(report,600);
window.addEventListener("error",e=>fetch("/error",{method:"POST",body:String(e.message).slice(0,120)}));
window.addEventListener("unhandledrejection",e=>fetch("/error",{method:"POST",body:String(e.reason).slice(0,120)}));
