import { runSessions, type RunSession, type InsertRunSession } from "@shared/schema";
import { db } from "./db";
import { desc, eq } from "drizzle-orm";

export interface IStorage {
  createRunSession(session: InsertRunSession): Promise<RunSession>;
  getRunSessions(): Promise<RunSession[]>;
  getRunSession(id: number): Promise<RunSession | undefined>;
  deleteRunSession(id: number): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  async createRunSession(session: InsertRunSession): Promise<RunSession> {
    const [result] = await db.insert(runSessions).values(session).returning();
    return result;
  }

  async getRunSessions(): Promise<RunSession[]> {
    return db.select().from(runSessions).orderBy(desc(runSessions.createdAt));
  }

  async getRunSession(id: number): Promise<RunSession | undefined> {
    const [session] = await db.select().from(runSessions).where(eq(runSessions.id, id));
    return session;
  }

  async deleteRunSession(id: number): Promise<void> {
    await db.delete(runSessions).where(eq(runSessions.id, id));
  }
}

export const storage = new DatabaseStorage();
