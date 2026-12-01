import { distillStep } from "./distill-step"
import { hermesStep } from "./hermes-step"
import { mcpStep } from "./mcp-step"
import { memoryStep } from "./memory-step"
import { ragStep } from "./rag-step"
import { skillsStep } from "./skills-step"
import type { SetupStep } from "./step"

/** In order: Hermes first, since every other step configures it. */
export const SETUP_STEPS: readonly SetupStep[] = [hermesStep, skillsStep, mcpStep, memoryStep, ragStep, distillStep]
