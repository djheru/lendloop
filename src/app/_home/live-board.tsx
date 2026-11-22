"use client";

import { usePreloadedQuery, useQuery } from "convex/react";
import type { Preloaded } from "convex/react";
import { api } from "@convex/_generated/api";
import { AvailableBoard } from "@/components/board/available-board";

interface PreloadedBoardProps {
  preloaded: Preloaded<typeof api.tools.listAvailable>;
}

/** Starts with the list that the server fetched, then stays live. */
export const PreloadedBoard = ({ preloaded }: PreloadedBoardProps) => (
  <AvailableBoard tools={usePreloadedQuery(preloaded)} />
);

/** Fetches in the browser. The page uses it when the server could not reach Convex. */
export const ClientBoard = () => <AvailableBoard tools={useQuery(api.tools.listAvailable)} />;
