export type Profile = { id: string; name: string; avatar: string };
export type Result = {
  playerId: string;
  name: string;
  avatar: string;
  rounds: number[];
  score: number;
  place: number;
};
export type Question = {
  id: string;
  deadlineAt: string;
  openedAt: string;
  answeredCount: number;
  eligibleCount: number;
  myAnswer: number | null;
  prompt?: { text?: string; image?: string };
  options?: { text?: string; image?: string; label?: string }[];
  correctSlot?: number;
  percentages?: number[];
};
export type Snapshot = {
  code: string;
  roomId: string;
  gameId: string;
  status:
    | "LOBBY"
    | "RULES"
    | "ROUND_INTRO"
    | "QUESTION_ACTIVE"
    | "ANSWER_REVEAL"
    | "ROUND_RESULTS"
    | "FINAL_RESULTS"
    | "FINISHED";
  version: number;
  round: number;
  position: number;
  isHost: boolean;
  playerId: string | null;
  serverTime: string;
  contentPreview?: boolean;
  players?: Profile[];
  myProfile?: Profile;
  myScore?: number;
  myResult?: Result;
  leaderboard?: Result[];
  question?: Question;
};
export type History = {
  gameId: string;
  finishedAt: string;
  leaderboard: Result[];
}[];
