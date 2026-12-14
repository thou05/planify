import { ConfigService } from '@nestjs/config';

type GeminiModelSetting =
  | 'GEMINI_CHAT_MODEL'
  | 'GEMINI_RISK_MODEL'
  | 'GEMINI_STANDUP_MODEL'
  | 'GEMINI_BREAKDOWN_MODEL'
  | 'GEMINI_INSIGHTS_MODEL';

export function* geminiAttempts(config: ConfigService, setting: GeminiModelSetting) {
  const fastModel = 'gemini-3.5-flash-lite';
  const preferredModel = config.get<string>(setting)?.trim() || fastModel;
  const models = [...new Set([preferredModel, fastModel, 'gemini-3.1-flash-lite'])].slice(0, 2);
  const deadline = AbortSignal.timeout(15_000);

  for (const model of models) {
    if (deadline.aborted) return;
    yield { model, abortSignal: AbortSignal.any([deadline, AbortSignal.timeout(7_500)]) };
  }
}
