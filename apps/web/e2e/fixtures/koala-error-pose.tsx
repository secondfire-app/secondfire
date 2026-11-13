import { LogoAvatar } from "@rakazo/ui-web";
import { createRoot } from "react-dom/client";

createRoot(document.getElementById("root")!).render(
  <>
    <LogoAvatar activity="error" motion={false} label="Motion off" />
    <LogoAvatar activity="error" size={20} label="Small" />
    <LogoAvatar activity="error" label="Paused" />
    <LogoAvatar activity="error" label="Reduced" />
  </>,
);
