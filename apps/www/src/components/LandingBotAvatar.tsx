import { demoFlame } from "../secondfire-art"; // SECONDFIRE: brand

export function LandingBotAvatar({
  color,
  size = 38,
  className,
}: {
  color: string;
  size?: number;
  className?: string;
}) {
  // SECONDFIRE: brand
  return <img alt="" src={demoFlame(color)} width={size} height={size} className={className} />;
}
