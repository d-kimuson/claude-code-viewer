import { Path } from "@effect/platform";
import { Effect } from "effect";

export const computeClaudeProjectFilePath = (options: {
  projectPath: string;
  claudeProjectsDirPath: string;
}) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const { projectPath, claudeProjectsDirPath } = options;

    const directoryName = path.resolve(projectPath).replace(/[^a-zA-Z0-9]/g, "-");
    return path.join(claudeProjectsDirPath, directoryName);
  });
