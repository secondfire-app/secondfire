import { demoFlame } from "../secondfire-art"; // KOALA: brand

export function LandingBotAvatar({
  color,
  size = 38,
  className,
}: {
  color: string;
  size?: number;
  className?: string;
}) {
  // KOALA: brand
  return <img alt="" src={demoFlame(color)} width={size} height={size} className={className} />;
}
