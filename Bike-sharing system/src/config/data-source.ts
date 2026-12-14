import "reflect-metadata";
import { DataSource } from "typeorm";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const requiredEnvVars = ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASS", "DB_NAME", "JWT_SECRET"] as const;
for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
}

if (process.env.JWT_SECRET!.length < 32) {
  throw new Error("JWT_SECRET must contain at least 32 characters");
}

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

export const AppDataSource = new DataSource({
  type: "postgres",
  host: process.env.DB_HOST!,
  port: Number(process.env.DB_PORT!),
  username: process.env.DB_USER!,
  password: process.env.DB_PASS!,
  database: process.env.DB_NAME!,
  synchronize: false,
  logging: process.env.DB_LOGGING === "true",
  entities: [path.join(currentDirectory, "../models/*.{ts,js}")],
  migrations: [path.join(currentDirectory, "../migrations/*.{ts,js}")],
  migrationsRun: true,
  migrationsTransactionMode: "all",
});
