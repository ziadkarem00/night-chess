import { PlayerProfile } from "@/types/chess";

export const INITIAL_TIME_MS = 10 * 60 * 1000; // Strict mandatory 10:00 clock
export const LOW_TIME_THRESHOLD_MS = 60 * 1000;

export const PLAYERS: PlayerProfile[] = [
  {
    id: "saif",
    name: "Saif",
    shortName: "Saif",
    avatar: "/portraits/saif.png",
    focalClass: "object-[50%_20%]",
  },
  {
    id: "walid",
    name: "Walid",
    shortName: "Walid",
    avatar: "/portraits/walid.png",
    focalClass: "object-[50%_22%]",
  },
  {
    id: "mohamed-essam",
    name: "Mohamed Essam",
    shortName: "M. Essam",
    avatar: "/portraits/mohamed-essam.png",
    focalClass: "object-[50%_24%]",
  },
  {
    id: "ziad",
    name: "Ziad",
    shortName: "Ziad",
    avatar: "/portraits/ziad.png",
    focalClass: "object-[50%_28%]",
  },
];

export function getPlayer(id: string | null | undefined): PlayerProfile | null {
  if (!id) return null;
  return PLAYERS.find((p) => p.id === id) ?? null;
}
