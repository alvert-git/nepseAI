import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'change-me-in-production-nepseai-secret',
  personalApiPin: process.env.PERSONAL_API_PIN || '',
  defaultGeminiApiKey: process.env.GEMINI_API_KEY || '',
  defaultGeminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  groqApiKey: process.env.GROQ_API_KEY?.trim() || '',
  mistralApiKey: process.env.MISTRAL_API_KEY?.trim() || '',
  alertPollIntervalMs: Number(process.env.ALERT_POLL_INTERVAL_MS || 60000),
  enforceMarketHours: process.env.ENFORCE_MARKET_HOURS !== 'false',
  nepseTlsVerify: process.env.NEPSE_TLS_VERIFY === 'true',
};
