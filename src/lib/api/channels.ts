import { api } from "./client";
import type { Channel, ChannelPlatform } from "./types";

export function listChannels() {
  return api.get<Channel[]>("/channels");
}

export function createChannel(input: { roomId: string; platform: ChannelPlatform; importUrl: string }) {
  return api.post<Channel>("/channels", input);
}

export function deleteChannel(id: string) {
  return api.delete<void>(`/channels/${id}`);
}
