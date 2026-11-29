import { marketClient } from "./market-foundation";

export async function journeyAction(command: string, payload: Record<string, unknown>) {
  const { data, error } = await marketClient!.rpc("journey_action", { command, payload });
  if (error) throw error;
  return data as string;
}
