import { api } from "./client";
import type { Channel, ChannelPlatform, OtaChannelReportRow } from "./types";

export function listChannels() {
  return api.get<Channel[]>("/channels");
}

export function createChannel(input: {
  roomId: string;
  platform: ChannelPlatform;
  importUrl: string;
}) {
  return api.post<Channel>("/channels", input);
}

export function updateChannelCommissionRate(id: string, commissionRatePercent: number | null) {
  return api.patch<Channel>(`/channels/${id}`, { commissionRatePercent });
}

export function deleteChannel(id: string) {
  return api.delete<void>(`/channels/${id}`);
}

export function getOtaChannelReport() {
  return api.get<OtaChannelReportRow[]>("/reports/ota-channels");
}
