import { mongoEval } from './mongo';

export interface FakeDiscordMember {
  id: string;
  username: string;
  globalName?: string;
  nick?: string;
  roles?: string[];
}

export interface FakeDiscordServer {
  guildId: string;
  name: string;
  roles?: { id: string; name: string; position: number }[];
  botRoles?: string[];
  members: FakeDiscordMember[];
}

export function fakeDiscordId(): string {
  const now = Date.now().toString().slice(-10);
  const random = Math.floor(Math.random() * 1e9)
    .toString()
    .padStart(9, '0');
  return `${now}${random}`;
}

export function seedFakeDiscordServer(server: FakeDiscordServer): void {
  const document = {
    guildId: server.guildId,
    name: server.name,
    roles: (server.roles ?? []).map((role) => ({ ...role, managed: false })),
    botRoles: server.botRoles ?? [],
    members: server.members.map((member) => ({
      user: { id: member.id, username: member.username, global_name: member.globalName ?? null },
      nick: member.nick ?? null,
      roles: member.roles ?? [],
    })),
  };
  mongoEval(`db.fake_discord_servers.insertOne(${JSON.stringify(document)})`);
}

export function removeFakeDiscordServer(guildId: string): void {
  mongoEval(`db.fake_discord_servers.deleteOne({ guildId: ${JSON.stringify(guildId)} })`);
}

export function connectToFakeDiscord(
  marketId: string,
  connection: { guildId: string; guildName: string; roleId?: string; roleName?: string },
  question = { key: 'discord_username', label: 'Discord Username' },
): void {
  const filter = `{ id: ${JSON.stringify(marketId)} }`;
  const field = { ...question, type: 'text', required: false };
  mongoEval(
    `const m = db.markets.findOne(${filter}); ` +
      `const fields = ((m.applicationForm || {}).fields || []).concat([${JSON.stringify(field)}]); ` +
      `db.markets.updateOne(${filter}, { $set: { 'applicationForm.fields': fields, ` +
      `discord: ${JSON.stringify({ ...connection, usernameQuestion: question.key })} } })`,
  );
}

export interface RoleRunOutcome {
  applicationId: string;
  outcome: 'given' | 'already_had' | 'not_found' | 'no_username' | 'not_yet' | 'failed';
  reason: string | null;
}

export function recordRoleRun(
  marketId: string,
  roleName: string,
  outcomes: RoleRunOutcome[],
): void {
  const run = { ranAt: new Date(Date.now() - 5 * 60_000).toISOString(), roleName, outcomes };
  mongoEval(
    `db.markets.updateOne({ id: ${JSON.stringify(marketId)} }, ` +
      `{ $set: { 'discord.roleRun': ${JSON.stringify(run)} } })`,
  );
}
