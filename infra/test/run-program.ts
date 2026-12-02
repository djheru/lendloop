import { spawnSync } from "node:child_process";

export interface ProgramResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a program of the test machine and returns its output. Vitest runs this file in Node.js. */
export const runProgram = (
  program: string,
  args: string[],
  environment: Record<string, string> = {},
): ProgramResult => {
  const { status, stdout, stderr } = spawnSync(program, args, {
    encoding: "utf8",
    env: { ...process.env, ...environment },
  });
  return { status, stdout, stderr };
};
