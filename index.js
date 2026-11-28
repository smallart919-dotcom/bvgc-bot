// ✈️ British Virtual Gliding Club — Discord bot
//
// Commands:
//   /canfly [user]  – quick 🟢/🔴 check: is this pilot current and allowed to fly solo?
//   /server startup – pre-filled form → live session post with banner (Join / I'm flying / Shut down)
//   /announce       – announcement embed (dark green banner)
//   /rules          – post / edit the rules embed
//   /licence        – issue / revoke / view SPL, TMG, IFP, BI, FI(S), FE(S), FI(C)
//   /logbook        – log books stored by the bot; BI+ add flights; Excel export
//   /progressbook   – BGA-syllabus progress books stored by the bot; BI+ sign exercises; Excel export
//   /guide setup    – pilot guide + instructor guide channels (with the Instructor Guide PDF)
//   /ticket         – support ticket panel, private ticket channels, transcripts
//   /mod            – warn, warnings, clearwarnings, timeout, untimeout, kick, ban, unban, purge, slowmode, lock, unlock
//   /checkflight    – posts the check flight panel. It stays there and works forever:
//                     ✈️ Submit · 🔍 Review · ⚠️ Require · 📊 My Status · 📋 Pending
//                     🟢 Clear for Solo · 📅 Put on Checks · 🎓 Sign Off Checks
//
// Currency: pilots off checks need a check flight every 28 days, SPL holders every year (auto, at midnight).
// Daily checks: pilots on checks need a check flight each day. "Clear for Solo" lasts until
// midnight (UK time) — then Cleared for Solo is removed and they get the Needs Check Flight role.
//
// On joining a server the bot creates a private #checkflight-settings channel.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client, GatewayIntentBits, EmbedBuilder, SlashCommandBuilder, PermissionFlagsBits, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ChannelType, AttachmentBuilder,
  ButtonBuilder, ButtonStyle, RoleSelectMenuBuilder, UserSelectMenuBuilder, ChannelSelectMenuBuilder,
  StringSelectMenuBuilder,
} = require('discord.js');

const { TOKEN } = process.env;
if (!TOKEN) { console.error('❌ Put your bot token in .env as TOKEN=...'); process.exit(1); }

// ================= branding =================
const CLUB = 'British Virtual Gliding Club';
// dark green theme
const GREEN = 0x1d4d27, BLUE = 0x2a6b55, BRIGHT = 0x3f9e4f, GREY = 0x55625a, AMBER = 0xc9a227, RED = 0xa83232;
const asset = (f) => path.join(__dirname, 'assets', f);
const BANNERS = { dark: 'banner-startup-dark.png', hills: 'banner-hills.png', shapes: 'banner-shapes.png' };
const file = (f) => new AttachmentBuilder(asset(f), { name: f });
const icon = () => client.user.displayAvatarURL();
// every embed starts dark green with the club footer (set your own colour/footer to override)
class Embed extends EmbedBuilder {
  constructor(data) { super(data); if (!data) this.setColor(GREEN).setFooter({ text: CLUB, iconURL: client.user?.displayAvatarURL() }); }
}

// ================= storage =================
const DATA_DIR = process.env.DATA_DIR || __dirname;           // where data.json, record files and backups live
fs.mkdirSync(DATA_DIR, { recursive: true });
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const db = (() => { try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return {}; } })();
db.nextId ??= 1; db.flights ??= []; db.guilds ??= {}; db.sessions ??= {}; db.required ??= {}; db.pilots ??= {};
// write to a temp file then swap, so a crash mid-save can never corrupt data.json
const save = () => { fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); };
function backup() { // one copy per day, keeps the last 30
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, path.join(dir, `data-${new Date().toISOString().slice(0, 10)}.json`));
  fs.readdirSync(dir).filter(f => f.startsWith('data-')).sort().slice(0, -30).forEach(f => fs.unlinkSync(path.join(dir, f)));
}
const cfg = (gid) => (db.guilds[gid] ??= { panels: [] });
const reqs = (gid) => (db.required[gid] ??= {});
const pilot = (gid, uid) => ((db.pilots[gid] ??= {})[uid] ??= {});
const londonDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const who = (r) => r.by === 'auto' ? '🤖 automatic' : `<@${r.by}>`;
const DAY = 864e5;
const offDays = (gid) => cfg(gid).offChecksDays ?? 28;
const splDays = (gid) => cfg(gid).splDays ?? 365;
// which recurring check applies to this member: SPL → yearly, off checks → 28 days
const splRoleOf = (guild) => cfg(guild.id).splRoleId ?? findLicenceRole(guild, 'SPL')?.id;
function currency(guild, member) {
  const c = cfg(guild.id), pl = pilot(guild.id, member.id), splRole = splRoleOf(guild);
  if (c.dailyRoleId && member.roles.cache.has(c.dailyRoleId)) return null; // on daily checks instead
  if (splRole && member.roles.cache.has(splRole)) return { days: splDays(guild.id), label: 'Annual SPL check', base: pl.lastCheck };
  if (pl.offChecksAt) return { days: offDays(guild.id), label: `${offDays(guild.id)}-day check`, base: pl.lastCheck ?? pl.offChecksAt };
  return null;
}
const DAY_OPTS = (ids, cur) => ids.map(([n, l]) => ({ label: l, value: `${n}`, default: cur === n }));

// ================= helpers =================
const PRESETS = [['1h', '1 hour'], ['12h', '12 hours'], ['1d', '1 day'], ['3d', '3 days'], ['7d', '1 week'], ['14d', '2 weeks'], ['30d', '30 days']];
function parseDuration(str) { // "30m", "12h", "7d", "1w", "1d12h" -> ms
  const clean = str.toLowerCase().replace(/\s+/g, '');
  const units = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };
  const parts = [...clean.matchAll(/(\d+)([smhdw])/g)];
  if (!parts.length || parts.map(p => p[0]).join('') !== clean) return null;
  return parts.reduce((t, [, n, u]) => t + Number(n) * units[u], 0);
}
function human(ms) {
  const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
  return [d && `${d}d`, h && `${h}h`, (m || (!d && !h)) && `${m}m`].filter(Boolean).join(' ');
}
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const eph = (content, extra = {}) => ({ content, ...extra, flags: MessageFlags.Ephemeral });
const btn = (id, label, emoji, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
const bar = (p, n = 14) => {
  const f = Math.round(Math.min(Math.max(p, 0), 1) * n);
  return `\`${'█'.repeat(f)}${'░'.repeat(n - f)}\` **${Math.round(Math.min(p, 1) * 100)}%**`;
};
const progress = (f) => (Date.now() - f.loggedAt) / (f.dueAt - f.loggedAt);
const pendingFor = (gid, uid) => db.flights.find(f => f.guildId === gid && f.userId === uid && f.status === 'pending');
const stats = (gid) => {
  const f = db.flights.filter(x => x.guildId === gid);
  const daily = cfg(gid).dailyRoleId && client.guilds.cache.get(gid)?.roles.cache.get(cfg(gid).dailyRoleId);
  return { pending: f.filter(x => x.status === 'pending').length, done: f.filter(x => x.status === 'completed').length,
    required: Object.keys(reqs(gid)).length, onChecks: daily ? daily.members.size : 0 };
};
const isInstructor = (m) => isBIPlus(m); // BI(S), FI(S), FE(S), FI(C), the instructor role, or Manage Roles
const roleSel = (id, ph, val) => { const m = new RoleSelectMenuBuilder().setCustomId(id).setPlaceholder(ph); if (val) m.setDefaultRoles(val); return row(m); };
async function applyRoles(member, { add = [], remove = [] }) {
  const notes = [];
  for (const id of add.filter(Boolean)) if (!member.roles.cache.has(id))
    await member.roles.add(id).then(() => notes.push(`+<@&${id}>`)).catch(() => notes.push(`⚠️ couldn't give <@&${id}>`));
  for (const id of remove.filter(Boolean)) if (member.roles.cache.has(id))
    await member.roles.remove(id).then(() => notes.push(`−<@&${id}>`)).catch(() => notes.push(`⚠️ couldn't remove <@&${id}>`));
  return notes;
}
const dm = (member, colour, title, text) => member?.send({ embeds: [new Embed().setColor(colour)
  .setAuthor({ name: CLUB, iconURL: icon() }).setTitle(title).setDescription(text)] }).catch(() => {});
const canManage = (guild, roleId) => { const r = guild.roles.cache.get(roleId); return r && r.position < guild.members.me.roles.highest.position; };
async function logTo(guild, embed) {
  const id = cfg(guild.id).logChannelId;
  const ch = id && await guild.channels.fetch(id).catch(() => null);
  if (ch?.isTextBased()) await ch.send({ embeds: [embed.setFooter({ text: CLUB, iconURL: icon() })] }).catch(console.error);
}

// ================= settings panel =================
function settingsPanel(guild) {
  const c = cfg(guild.id), s = stats(guild.id);
  const ready = c.roleId && c.durationMs;
  const embed = new Embed()
    .setColor(ready ? GREEN : AMBER).setThumbnail(icon())
    .setTitle('⚙️ Check Flight Settings')
    .setDescription(ready ? '✅ **All set!** Post the panel with `/checkflight`.' : '👋 **Quick setup:** pick the **role** and the **time** below. That\'s it.')
    .addFields(
      { name: '🎖️ Role given', value: c.roleId ? `<@&${c.roleId}>` : '⚠️ Pick below', inline: true },
      { name: '⏱️ Time until role', value: c.durationMs ? human(c.durationMs) : '⚠️ Pick below', inline: true },
      { name: '👨‍✈️ Instructors', value: c.instructorRoleId ? `<@&${c.instructorRoleId}>` : 'Manage Roles perm', inline: true },
      { name: '⚠️ Needs Check Flight role', value: c.requiredRoleId ? `<@&${c.requiredRoleId}>` : 'None (optional)', inline: true },
      { name: '📜 Log channel', value: c.logChannelId ? `<#${c.logChannelId}>` : 'None (optional)', inline: true },
      { name: '📊 Stats', value: `⏳ ${s.pending} · ✅ ${s.done} · ⚠️ ${s.required}`, inline: true },
    )
    .setFooter({ text: `${CLUB} · Manage Server needed to change`, iconURL: icon() });

  const log = new ChannelSelectMenuBuilder().setCustomId('cfg_log').setPlaceholder('📜 Log channel (optional)').addChannelTypes(ChannelType.GuildText);
  if (c.logChannelId) log.setDefaultChannels(c.logChannelId);
  const dur = new StringSelectMenuBuilder().setCustomId('cfg_duration').setPlaceholder('⏱️ Time until role is given')
    .addOptions([...PRESETS.map(([v, l]) => ({ label: l, value: v, default: c.durationText === v })),
      { label: 'Custom…', value: 'custom', emoji: '✏️', default: !!c.durationText && !PRESETS.some(([v]) => v === c.durationText) }]);
  return {
    embeds: [embed],
    components: [
      roleSel('cfg_role', '🎖️ Role given after a check flight', c.roleId),
      row(dur),
      roleSel('cfg_instructor', '👨‍✈️ Instructor role (who can use the panel)', c.instructorRoleId),
      roleSel('cfg_required', '⚠️ Needs Check Flight role', c.requiredRoleId),
      row(log),
    ],
  };
}

function soloPanel(guild) {
  const c = cfg(guild.id), s = stats(guild.id);
  const ready = c.dailyRoleId && c.soloRoleId && c.requiredRoleId;
  const embed = new Embed()
    .setColor(ready ? GREEN : AMBER).setThumbnail(icon())
    .setTitle('🪂 Daily Checks, Solo & Currency')
    .setDescription([
      '**How it works**',
      '> 📅 **Put on Checks** — pilot gets the Daily Checks role',
      '> 🟢 **Clear for Solo** — after their daily check flight, until **midnight (UK)**',
      '> 🕛 **At midnight** — Cleared for Solo is removed, pilots on checks get Needs Check Flight',
      '> 🎓 **Sign Off Checks** — off daily checks for good',
      `> 🗓️ **Off checks** — automatic check flight every **${offDays(guild.id)} days**`,
      `> 🪪 **SPL holders** — automatic check flight every **${splDays(guild.id)} days**`,
      ready ? '' : '\n⚠️ Pick the roles below (and the **Needs Check Flight** role above).',
    ].join('\n'))
    .addFields(
      { name: '📅 Daily Checks role', value: c.dailyRoleId ? `<@&${c.dailyRoleId}>` : '⚠️ Pick below', inline: true },
      { name: '🟢 Cleared for Solo role', value: c.soloRoleId ? `<@&${c.soloRoleId}>` : '⚠️ Pick below', inline: true },
      { name: '⚠️ Needs Check Flight role', value: c.requiredRoleId ? `<@&${c.requiredRoleId}>` : '⚠️ Set above', inline: true },
      { name: '🪪 SPL role', value: splRoleOf(guild) ? `<@&${splRoleOf(guild)}>${c.splRoleId ? '' : ' (auto)'}` : 'None found', inline: true },
      { name: '🗓️ Off checks', value: `every ${offDays(guild.id)} days`, inline: true },
      { name: '🗓️ SPL', value: `every ${splDays(guild.id)} days`, inline: true },
      { name: '📊 On checks', value: `${s.onChecks}`, inline: true },
    )
    .setFooter({ text: `${CLUB} · Checked daily at 00:00 UK time`, iconURL: icon() });
  return {
    embeds: [embed],
    components: [
      roleSel('cfg_daily', '📅 Daily Checks role', c.dailyRoleId),
      roleSel('cfg_solo', '🟢 Cleared for Solo role', c.soloRoleId),
      roleSel('cfg_spl', '🪪 SPL role', c.splRoleId),
      row(new StringSelectMenuBuilder().setCustomId('cfg_offdays').setPlaceholder('🗓️ Check flight interval — off checks')
        .addOptions(DAY_OPTS([[14, 'Off checks: every 14 days'], [21, 'Off checks: every 21 days'], [28, 'Off checks: every 28 days'], [42, 'Off checks: every 6 weeks'], [56, 'Off checks: every 8 weeks'], [90, 'Off checks: every 90 days']], offDays(guild.id)))),
      row(new StringSelectMenuBuilder().setCustomId('cfg_spldays').setPlaceholder('🗓️ Check flight interval — SPL')
        .addOptions(DAY_OPTS([[90, 'SPL: every 3 months'], [180, 'SPL: every 6 months'], [365, 'SPL: every year'], [730, 'SPL: every 2 years']], splDays(guild.id)))),
    ],
  };
}

async function setupGuild(guild) {
  await guild.members.fetch().catch(() => {}); // so role counts are right
  await guild.commands.set(commands);
  const c = cfg(guild.id);
  let ch = c.settingsChannelId && await guild.channels.fetch(c.settingsChannelId).catch(() => null);
  if (!ch) {
    ch = await guild.channels.create({
      name: 'checkflight-settings', type: ChannelType.GuildText, topic: 'Check flight bot settings — staff only',
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory] },
      ],
    });
    c.settingsChannelId = ch.id; c.settingsMessageId = null;
  }
  const msg = c.settingsMessageId && await ch.messages.fetch(c.settingsMessageId).catch(() => null);
  if (msg) await msg.edit(settingsPanel(guild)); else c.settingsMessageId = (await ch.send(settingsPanel(guild))).id;
  const msg2 = c.soloMessageId && await ch.messages.fetch(c.soloMessageId).catch(() => null);
  if (msg2) await msg2.edit(soloPanel(guild)); else c.soloMessageId = (await ch.send(soloPanel(guild))).id;
  const msg3 = c.panel3Id && await ch.messages.fetch(c.panel3Id).catch(() => null);
  if (msg3) await msg3.edit(clubPanel(guild)); else c.panel3Id = (await ch.send(clubPanel(guild))).id;
  save();
  await refreshPanels(guild);
}

// ================= check flight panel =================
function checkflightPanel(guild, imageUrl) {
  const c = cfg(guild.id), s = stats(guild.id);
  const embed = new Embed()
    .setColor(GREEN).setAuthor({ name: CLUB, iconURL: icon() })
    .setTitle('✈️ Check Flights')
    .setDescription([
      '**👨‍✈️ Instructors**',
      '> ✈️ **Submit** — log a check flight you\'ve done with a pilot',
      '> 🔍 **Review** — see a pilot\'s check flight history',
      '> ⚠️ **Require** — make a pilot do a check flight',
      '> 🟢 **Clear for Solo** — after today\'s check (lasts until midnight)',
      '> 📅 **Put on Checks** · 🎓 **Sign Off Checks**',
      '',
      '**🧑‍✈️ Pilots** — press **📊 My Status**',
      '',
      c.roleId && c.durationMs ? `Pilots get <@&${c.roleId}> **${human(c.durationMs)}** after their check flight.` : '⚠️ *Not set up yet — see the settings channel.*',
    ].join('\n'))
    .addFields(
      { name: '⏳ In progress', value: `${s.pending}`, inline: true },
      { name: '✅ Signed off', value: `${s.done}`, inline: true },
      { name: '⚠️ Check required', value: `${s.required}`, inline: true },
      { name: '📅 On daily checks', value: `${s.onChecks}`, inline: true },
    )
    .setImage(imageUrl ?? 'attachment://banner-checkflights.png')
    .setFooter({ text: 'Blue skies! ☀️', iconURL: icon() });
  return {
    embeds: [embed],
    components: [row(
      btn('cf_submit', 'Submit', '✈️', ButtonStyle.Success),
      btn('cf_review', 'Review', '🔍', ButtonStyle.Primary),
      btn('cf_require', 'Require', '⚠️', ButtonStyle.Danger),
      btn('cf_status', 'My Status', '📊'),
      btn('cf_pending', 'Pending', '📋'),
    ), row(
      btn('cf_solo', 'Clear for Solo', '🟢', ButtonStyle.Success),
      btn('cf_checks', 'Put on Checks', '📅'),
      btn('cf_offchecks', 'Sign Off Checks', '🎓', ButtonStyle.Primary),
    )],
    ...(imageUrl ? {} : { files: [file('banner-checkflights.png')] }),
  };
}

async function refreshPanels(guild) {
  const c = cfg(guild.id), alive = [];
  for (const p of c.panels) {
    const ch = await guild.channels.fetch(p.channelId).catch(() => null);
    const msg = ch && await ch.messages.fetch(p.messageId).catch(() => null);
    if (!msg) continue;
    alive.push(p);
    await msg.edit(checkflightPanel(guild, msg.embeds[0]?.image?.url)).catch(() => {});
  }
  c.panels = alive;
  const sch = c.settingsChannelId && await guild.channels.fetch(c.settingsChannelId).catch(() => null);
  const smsg = sch && c.settingsMessageId && await sch.messages.fetch(c.settingsMessageId).catch(() => null);
  if (smsg) await smsg.edit(settingsPanel(guild)).catch(() => {});
  const smsg2 = sch && c.soloMessageId && await sch.messages.fetch(c.soloMessageId).catch(() => null);
  if (smsg2) await smsg2.edit(soloPanel(guild)).catch(() => {});
  const smsg3 = sch && c.panel3Id && await sch.messages.fetch(c.panel3Id).catch(() => null);
  if (smsg3) await smsg3.edit(clubPanel(guild)).catch(() => {});
  save();
}

// ----- review a pilot -----
async function reviewView(guild, uid) {
  const user = await client.users.fetch(uid);
  const member = await guild.members.fetch(uid).catch(() => null);
  const c = cfg(guild.id), r = reqs(guild.id)[uid], p = pendingFor(guild.id, uid);
  const history = db.flights.filter(f => f.guildId === guild.id && f.userId === uid).sort((a, b) => b.loggedAt - a.loggedAt);
  const done = history.filter(f => f.status === 'completed');
  const ICON = { completed: '✅', pending: '⏳', cancelled: '🗑️' };

  let status, colour;
  if (p) { status = `⏳ **In progress** — signed off ${ts(p.dueAt)}\n${bar(progress(p))}`; colour = BLUE; }
  else if (r) { status = `⚠️ **Check flight required**\nBy ${who(r)} ${ts(r.at)}${r.reason ? `\n> ${r.reason}` : ''}`; colour = RED; }
  else if (member && c.roleId && member.roles.cache.has(c.roleId)) { status = `✅ **Signed off** — has <@&${c.roleId}>`; colour = BRIGHT; }
  else { status = '➖ **No check flight yet**'; colour = GREY; }
  if (p && r) status += `\n⚠️ Was required by ${who(r)}${r.reason ? `: ${r.reason}` : ''}`;
  const pl = pilot(guild.id, uid), onChecks = !!(member && c.dailyRoleId && member.roles.cache.has(c.dailyRoleId));
  const cleared = !!(member && c.soloRoleId && member.roles.cache.has(c.soloRoleId));
  let checks = null;
  if (onChecks) checks = `📅 **On daily checks**${pl.onChecksAt ? ` since ${ts(pl.onChecksAt, 'D')}` : ''}`;
  else if (pl.offChecksAt) checks = `🎓 **Off checks** since ${ts(pl.offChecksAt, 'D')}`;
  const cur = member && currency(guild, member);
  if (cur) {
    const base = cur.base ?? Date.now(), next = base + cur.days * DAY;
    checks = `${checks ? checks + '\n' : ''}🗓️ **${cur.label}** — last ${cur.base ? ts(cur.base, 'D') : '*not recorded yet*'} · next due ${ts(next, 'D')} (${ts(next)})`;
  }
  if (cleared) checks = `${checks ? checks + '\n' : ''}🟢 **Cleared for solo today** by <@${pl.clearedBy}> — ends at midnight`;
  else if (onChecks) checks += '\n🔴 Not cleared for solo today';

  const embed = new Embed()
    .setColor(colour).setAuthor({ name: `${user.displayName} (@${user.username})`, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 256 })).setTitle('🔍 Check flight review')
    .addFields(
      { name: 'Status', value: status },
      ...(checks ? [{ name: '🪂 Daily checks & solo', value: checks }] : []),
      ...(member && heldLicences(guild, member).length ? [{ name: '🪪 Licences & ratings', value: heldLicences(guild, member).join(' · ') }] : []),
      ...(activeBook(guild.id, uid) ? [{ name: '📘 Progress book', value: bookLine(guild.id, activeBook(guild.id, uid)) }] : []),
      { name: `📖 History (${history.length})`, value: history.slice(0, 8).map(f =>
        `${ICON[f.status] ?? '❌'} **#${f.id}** ${ts(f.loggedAt, 'd')} · <@${f.loggedBy}>${f.notes ? `\n> ${f.notes.slice(0, 80)}${f.notes.length > 80 ? '…' : ''}` : ''}`).join('\n').slice(0, 1024) || '*Nothing logged yet*' },
    )
    .setFooter({ text: `${done.length} completed · ${member ? 'In server' : 'Not in server'}`, iconURL: icon() });

  const buttons = [btn(`rv:submit:${uid}`, 'Submit check flight', '✈️', ButtonStyle.Success).setDisabled(!!p || user.bot)];
  buttons.push(r ? btn(`rv:clear:${uid}`, 'Clear requirement', '🧹') : btn(`rv:require:${uid}`, 'Require check flight', '⚠️', ButtonStyle.Danger).setDisabled(user.bot));
  if (p) buttons.push(btn(`rv:signoff:${p.id}`, 'Sign off now', '🎉', ButtonStyle.Primary), btn(`rv:cancel:${p.id}`, 'Cancel', '🗑️'));
  const row2 = [btn(`rv:solo:${uid}`, cleared ? 'Cleared ✓' : 'Clear for Solo', '🟢', ButtonStyle.Success).setDisabled(cleared || !c.soloRoleId || user.bot)];
  if (onChecks) row2.push(btn(`rv:offchecks:${uid}`, 'Sign Off Checks', '🎓', ButtonStyle.Primary));
  else row2.push(btn(`rv:checks:${uid}`, 'Put on Checks', '📅').setDisabled(!c.dailyRoleId || user.bot));
  return { content: '', embeds: [embed], components: [row(...buttons), row(...row2)] };
}

function pendingView(gid) {
  const pending = db.flights.filter(f => f.guildId === gid && f.status === 'pending').sort((a, b) => a.dueAt - b.dueAt);
  const required = Object.entries(reqs(gid)).filter(([uid]) => !pendingFor(gid, uid));
  const embed = new Embed().setColor(GREEN).setTitle('📋 Pending')
    .addFields(
      { name: `⏳ In progress (${pending.length})`, value: pending.map(f => `**#${f.id}** <@${f.userId}> — ${ts(f.dueAt)}\n${bar(progress(f), 10)}`).join('\n').slice(0, 1024) || 'Nobody 🌤️' },
      { name: `⚠️ Check required (${required.length})`, value: required.map(([uid, r]) => `<@${uid}> — by ${who(r)} ${ts(r.at)}`).join('\n').slice(0, 1024) || 'Nobody 🌤️' },
      { name: '📅 On daily checks', value: (() => {
        const role = cfg(gid).dailyRoleId && client.guilds.cache.get(gid)?.roles.cache.get(cfg(gid).dailyRoleId);
        const solo = cfg(gid).soloRoleId;
        return role ? [...role.members.values()].map(m => `<@${m.id}>${solo && m.roles.cache.has(solo) ? ' — 🟢 cleared today' : ''}`)
          .join('\n').slice(0, 1024) || 'Nobody 🌤️' : '*Daily Checks role not set*';
      })() },
    ).setFooter({ text: 'Use 🔍 Review on a pilot to take action', iconURL: icon() });
  return { content: '', embeds: [embed], components: [] };
}

// ================= actions =================
async function signOff(f, by) {
  const guild = await client.guilds.fetch(f.guildId);
  const member = await guild.members.fetch(f.userId).catch(() => null);
  if (!member) { f.status = 'failed (member left)'; save(); return; }
  await member.roles.add(f.roleId, `Check flight #${f.id} complete`);
  const c = cfg(guild.id);
  if (c.requiredRoleId && member.roles.cache.has(c.requiredRoleId)) await member.roles.remove(c.requiredRoleId).catch(() => {});
  delete reqs(guild.id)[f.userId];
  f.status = 'completed'; f.completedAt = Date.now(); save();
  const roleName = guild.roles.cache.get(f.roleId)?.name ?? 'new';
  member.send({ embeds: [new Embed().setColor(BRIGHT).setAuthor({ name: CLUB, iconURL: icon() }).setTitle('🎉 You\'re signed off!')
    .setDescription(`Your check flight period is complete — you now have the **${roleName}** role.\nBlue skies! ☀️`)] }).catch(() => {});
  await logTo(guild, new Embed().setColor(BRIGHT).setTitle(`🎉 Check flight #${f.id} — signed off`)
    .setDescription(`<@${f.userId}> now has <@&${f.roleId}>${by ? ` (signed off early by <@${by}>)` : ''}.`).setTimestamp());
  await refreshPanels(guild);
}

// ----- daily checks / solo -----
async function soloAction(action, guild, uid, by) {
  const c = cfg(guild.id), pl = pilot(guild.id, uid);
  const member = await guild.members.fetch(uid).catch(() => null);
  if (!member) return '❌ That person isn\'t in the server.';
  if (member.user.bot) return '🤖 That\'s a bot — pick a pilot.';
  const onChecks = c.dailyRoleId && member.roles.cache.has(c.dailyRoleId);
  let notes = [], log;

  if (action === 'solo') {
    if (!c.soloRoleId) return '⚠️ Set the **Cleared for Solo** role in the settings channel first.';
    if (member.roles.cache.has(c.soloRoleId)) return `🟢 ${member} is already cleared for solo today.`;
    notes = await applyRoles(member, { add: [c.soloRoleId], remove: [c.requiredRoleId] });
    delete reqs(guild.id)[uid]; pl.clearedAt = Date.now(); pl.clearedBy = by; pl.lastCheck = Date.now();
    dm(member, BRIGHT, '🟢 Cleared for solo!', `<@${by}> has cleared you for solo today. Have a great flight! 🪂\n\n*Your clearance ends at midnight.*`);
    log = [BRIGHT, '🟢 Cleared for solo', `${member} — by <@${by}> · until midnight`];
  }
  if (action === 'checks') {
    if (!c.dailyRoleId) return '⚠️ Set the **Daily Checks** role in the settings channel first.';
    if (onChecks) return `📅 ${member} is already on daily checks.`;
    const clearedToday = c.soloRoleId && member.roles.cache.has(c.soloRoleId);
    notes = await applyRoles(member, { add: [c.dailyRoleId, clearedToday ? null : c.requiredRoleId] });
    if (!clearedToday) reqs(guild.id)[uid] = { by, reason: 'On daily checks — check flight needed before solo', at: Date.now() };
    pl.onChecksAt = Date.now(); delete pl.offChecksAt;
    dm(member, BLUE, '📅 You\'re on daily checks', 'You\'ll need a check flight with an instructor each day before flying solo.\nAn instructor will sign you off checks when you\'re ready.');
    log = [BLUE, '📅 Put on daily checks', `${member} — by <@${by}>`];
  }
  if (action === 'offchecks') {
    if (!onChecks && !reqs(guild.id)[uid]) return `${member} isn't on daily checks.`;
    notes = await applyRoles(member, { remove: [c.dailyRoleId, c.requiredRoleId] });
    delete reqs(guild.id)[uid]; pl.offChecksAt = Date.now(); pl.lastCheck = Date.now();
    dm(member, BRIGHT, '🎓 You\'re off checks!', `<@${by}> has signed you off daily checks. Congratulations! 🎉`);
    log = [BRIGHT, '🎓 Signed off checks', `${member} — by <@${by}>`];
  }
  save();
  await logTo(guild, new Embed().setColor(log[0]).setTitle(log[1]).setDescription(log[2] + (notes.length ? `\n${notes.join(' · ')}` : '')).setTimestamp());
  await refreshPanels(guild);
  return null;
}

// at midnight UK: Cleared for Solo ends; pilots on checks need a check flight again
async function midnightReset(guild) {
  const c = cfg(guild.id);
  const members = await guild.members.fetch();
  let expired = 0, needCheck = 0;
  const due = [];
  const flag = async (m, reason) => {
    if (c.requiredRoleId) await m.roles.add(c.requiredRoleId, reason).catch(() => {});
    reqs(guild.id)[m.id] = { by: 'auto', reason, at: Date.now() };
  };
  for (const m of members.values()) {
    if (m.user.bot) continue;
    // 1. daily checks: solo clearance ends, pilots on checks need a check again
    const hadSolo = !!c.soloRoleId && m.roles.cache.has(c.soloRoleId);
    const onChecks = c.dailyRoleId ? m.roles.cache.has(c.dailyRoleId) : hadSolo;
    if (hadSolo) { await m.roles.remove(c.soloRoleId, 'Solo clearance ended at midnight').catch(() => {}); expired++; }
    if (onChecks && !reqs(guild.id)[m.id]) { await flag(m, 'Daily check flight needed (on checks)'); needCheck++; }
    // 2. currency: off checks every 28 days, SPL every year
    const cur = !onChecks && currency(guild, m);
    if (!cur || reqs(guild.id)[m.id]) continue;
    const pl = pilot(guild.id, m.id);
    if (!cur.base) { pl.lastCheck = Date.now(); continue; } // first time we've seen them (e.g. new SPL holder) — start counting today
    if (Date.now() - cur.base >= cur.days * DAY - 60e3) {
      await flag(m, `${cur.label} due (last check ${new Date(cur.base).toLocaleDateString('en-GB')})`);
      dm(m, AMBER, '🗓️ Check flight due', `Your **${cur.label}** is due — please fly with an instructor before flying solo again.`);
      due.push(`<@${m.id}> — ${cur.label}`);
    }
  }
  save();
  if (expired || needCheck || due.length) await logTo(guild, new Embed().setColor(GREY).setTitle('🕛 Midnight reset')
    .setDescription([`🟢 ${expired} solo clearance(s) ended`, `📅 ${needCheck} pilot(s) on checks need a check flight`,
      `🗓️ ${due.length} recurring check(s) due${due.length ? `\n${due.join('\n')}` : ''}`].join('\n').slice(0, 4000)).setTimestamp());
  await refreshPanels(guild);
}

// ----- /canfly -----
async function canFlyView(guild, uid) {
  const user = await client.users.fetch(uid);
  const member = await guild.members.fetch(uid).catch(() => null);
  const c = cfg(guild.id), r = reqs(guild.id)[uid], p = pendingFor(guild.id, uid), pl = pilot(guild.id, uid);
  const has = (id) => !!(member && id && member.roles.cache.has(id));
  const onChecks = has(c.dailyRoleId), cleared = has(c.soloRoleId), spl = has(splRoleOf(guild));
  const cur = member && currency(guild, member);
  const next = cur && (cur.base ?? Date.now()) + cur.days * DAY;

  let verdict, colour, why;
  if (user.bot) [verdict, colour, why] = ['🤖 IT\'S A BOT', GREY, 'Bots don\'t fly. Probably.'];
  else if (!member) [verdict, colour, why] = ['🔴 CANNOT FLY', RED, 'Not in the server.'];
  else if (r) [verdict, colour, why] = ['🔴 CANNOT FLY', RED, `⚠️ **Check flight required** — by ${who(r)} ${ts(r.at)}${r.reason ? `\n> ${r.reason}` : ''}`];
  else if (onChecks) [verdict, colour, why] = cleared
    ? ['🟢 CAN FLY SOLO', BRIGHT, `📅 On daily checks — 🟢 **cleared for solo today** by <@${pl.clearedBy}>\nClearance ends at midnight.`]
    : ['🔴 CANNOT FLY SOLO', RED, '📅 On daily checks — **not cleared today**. Needs a check flight first.'];
  else if (cur && next <= Date.now()) [verdict, colour, why] = ['🔴 CANNOT FLY', RED, `🗓️ **${cur.label} overdue** — was due ${ts(next, 'D')}`];
  else if (p) [verdict, colour, why] = ['🟡 CHECK DONE — SIGN-OFF PENDING', AMBER, `✈️ Check flight with <@${p.loggedBy}> ${ts(p.loggedAt)}\n🎖️ <@&${p.roleId}> given ${ts(p.dueAt)}`];
  else if (cur) [verdict, colour, why] = ['🟢 CAN FLY', BRIGHT, `✅ **Current** — ${cur.label} due ${ts(next, 'D')} (${ts(next)})`];
  else if (has(c.roleId) || spl || pl.offChecksAt) [verdict, colour, why] = ['🟢 CAN FLY', BRIGHT, '✅ Signed off — no recurring check tracked yet.'];
  else [verdict, colour, why] = ['🔴 CANNOT FLY', RED, '➖ No check flight or sign-off on record.'];

  const tags = [heldLicences(guild, member).map(l => `🪪 ${l}`).join(' ') || null, onChecks && '📅 On checks', !onChecks && pl.offChecksAt && '🎓 Off checks', has(c.roleId) && `🎖️ <@&${c.roleId}>`].filter(Boolean);
  const last = db.flights.filter(f => f.guildId === guild.id && f.userId === uid).sort((a, b) => b.loggedAt - a.loggedAt)[0];
  return new Embed()
    .setColor(colour).setTitle(verdict)
    .setAuthor({ name: `${user.displayName} (@${user.username})`, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 256 }))
    .setDescription(why)
    .addFields(
      ...(tags.length ? [{ name: 'Pilot', value: tags.join(' · ') }] : []),
      { name: '🕐 Last check', value: (pl.lastCheck ?? last?.loggedAt) ? ts(pl.lastCheck ?? last.loggedAt, 'D') : '—', inline: true },
      ...(cur ? [{ name: '🗓️ Next due', value: ts(next, 'D'), inline: true }] : []),
    )
    .setFooter({ text: CLUB, iconURL: icon() }).setTimestamp();
}

function submitProblem(guild, member, user) {
  const c = cfg(guild.id), p = pendingFor(guild.id, user.id);
  if (user.bot) return '🤖 That\'s a bot — pick a pilot.';
  if (!member) return '❌ That person isn\'t in the server.';
  if (p) return `⏳ ${user} already has a check flight in progress (#${p.id}, signed off ${ts(p.dueAt)}).`;
  if (member.roles.cache.has(c.roleId) && !reqs(guild.id)[user.id]) return `✅ ${user} is already signed off. Use **⚠️ Require** first if they need another check.`;
  return null;
}
const notesModal = (uid, name) => new ModalBuilder().setCustomId(`submit:${uid}`).setTitle(`✈️ Check flight — ${name}`.slice(0, 45))
  .addComponents(row(new TextInputBuilder().setCustomId('notes').setLabel('Notes (optional)').setStyle(TextInputStyle.Paragraph)
    .setRequired(false).setMaxLength(1000).setPlaceholder('e.g. Circuits, launch failure, spin recovery — all good 👍')));
const reasonModal = (uid, name) => new ModalBuilder().setCustomId(`require:${uid}`).setTitle(`⚠️ Require check — ${name}`.slice(0, 45))
  .addComponents(row(new TextInputBuilder().setCustomId('reason').setLabel('Reason (they\'ll see this)').setStyle(TextInputStyle.Paragraph)
    .setRequired(false).setMaxLength(500).setPlaceholder('e.g. Not flown in 90 days / heavy landing / new to the club')));

// ================= server start-up =================
function sessionEmbed(base, s) {
  const fields = (base.fields ?? []).filter(f => !f.name.startsWith('🧑‍✈️') && !f.name.startsWith('⏱️'));
  fields.push({ name: `🧑‍✈️ Pilots flying (${s.attendees.length})`, value: (s.attendees.map(id => `<@${id}>`).join(', ') || '*Nobody yet — be the first!*').slice(0, 1024) });
  if (!s.open) fields.push({ name: '⏱️ Server was open for', value: human(s.closedAt - s.startedAt) });
  return EmbedBuilder.from(base).setFields(fields);
}
function sessionButtons(s) {
  if (!s.open) return [];
  const b = [btn('ss_fly', 'I\'m flying', '🙋', ButtonStyle.Success), btn('ss_close', 'Shut down', '🛑', ButtonStyle.Danger)];
  if (s.link) b.unshift(new ButtonBuilder().setLabel('Join Server').setEmoji('✈️').setStyle(ButtonStyle.Link).setURL(s.link));
  return [row(...b)];
}

// ================= commands =================
const commands = [
  new SlashCommandBuilder().setName('server').setDescription('Game server announcements')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand(s => s.setName('startup').setDescription('Announce a server start-up')
      .addStringOption(o => o.setName('link').setDescription('Roblox game / private server link (adds a Join button)'))
      .addRoleOption(o => o.setName('ping').setDescription('Role to ping'))
      .addStringOption(o => o.setName('banner').setDescription('Banner image (default: Dark green)')
        .addChoices({ name: '🌲 Dark green', value: 'dark' }, { name: '☁️ Hills', value: 'hills' }, { name: '🟢 Shapes', value: 'shapes' }, { name: 'None', value: 'none' }))
      .addChannelOption(o => o.setName('channel').setDescription('Where to post (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption(o => o.setName('image').setDescription('Custom image URL instead of a banner'))),
  new SlashCommandBuilder().setName('canfly').setDescription('Quick check: is a pilot current and allowed to fly?')
    .addUserOption(o => o.setName('user').setDescription('Pilot to check (default: you)'))
    .addBooleanOption(o => o.setName('public').setDescription('Show the answer to everyone in the channel')),
  new SlashCommandBuilder().setName('checkflight').setDescription('Post the check flight panel')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addChannelOption(o => o.setName('channel').setDescription('Where to post (default: here)').addChannelTypes(ChannelType.GuildText)),
].map(c => c.toJSON());

// ================= client =================
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const drafts = new Map();

client.once('clientReady', async () => {
  console.log(`✈️  ${client.user.tag} is online in ${client.guilds.cache.size} server(s)`);
  if (!db.avatarSet) { // set the BVGC logo as the bot's profile picture (once)
    await client.user.setAvatar(asset('logo-round.png')).then(() => { db.avatarSet = true; save(); })
      .catch(e => console.warn('Could not set avatar:', e.message));
  }
  for (const g of client.guilds.cache.values()) await setupGuild(g).catch(e => console.error(`Setup ${g.name}:`, e.message));
  backup();
  db.lastDiscordBackup ??= Date.now(); save();
  checkDue();
  setInterval(() => checkDue().catch(e => console.error('checkDue:', e.message)), 30_000);
  renewCheck(); setInterval(() => renewCheck().catch(e => console.error('renewCheck:', e.message)), 30 * 60_000);
});
client.on('guildCreate', g => setupGuild(g).catch(e => console.error(`Setup ${g.name}:`, e.message)));

async function checkDue() {
  for (const f of db.flights.filter(f => f.status === 'pending' && f.dueAt <= Date.now()))
    await signOff(f).catch(e => console.error(`Flight #${f.id}:`, e.message));
  const today = londonDate(); // runs once per UK day — also catches up if the bot was offline at midnight
  if (!db.lastReset) { db.lastReset = today; save(); }
  if (db.lastReset !== today) {
    db.lastReset = today; save(); backup();
    weeklyBackups().catch(e => console.error('Weekly backup:', e.message));
    for (const g of client.guilds.cache.values()) await midnightReset(g).catch(e => console.error(`Midnight ${g.name}:`, e.message));
  }
}

client.on('interactionCreate', async (i) => {
  if (!i.inGuild()) return;
  const c = cfg(i.guildId);
  const id = i.customId ?? '';
  try {
    // ================= /server startup =================
    if (i.isChatInputCommand() && i.commandName === 'server') {
      const link = i.options.getString('link');
      if (link && !/^https?:\/\//i.test(link)) return i.reply(eph('❌ The link needs to start with `https://`'));
      drafts.set(i.user.id, { link, pingId: i.options.getRole('ping')?.id, image: i.options.getString('image'),
        banner: i.options.getString('banner') ?? 'dark', channelId: (i.options.getChannel('channel') ?? i.channel).id });
      const field = (fid, label, style, required, max, value, ph) => {
        const t = new TextInputBuilder().setCustomId(fid).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
        if (ph) t.setPlaceholder(ph); if (value) t.setValue(value);
        return row(t);
      };
      return i.showModal(new ModalBuilder().setCustomId('ss_modal').setTitle('🛫 Server start-up').addComponents(
        field('title', 'Title', TextInputStyle.Short, true, 256, '🛫 Server Start-Up'),
        field('message', 'Message', TextInputStyle.Paragraph, true, 3500, 'The server is open — come and fly! 🪂', 'Supports **markdown** and new lines'),
        field('airfield', 'Airfield', TextInputStyle.Short, false, 100, null, 'e.g. Kitson Field'),
        field('launch', 'Launch method', TextInputStyle.Short, false, 100, 'Winch / Aerotow'),
        field('extra', 'Anything else? (optional)', TextInputStyle.Short, false, 200, null, 'e.g. Wind 240/12, cloudbase 3500ft'),
      ));
    }

    if (i.isModalSubmit() && id === 'ss_modal') {
      const d = drafts.get(i.user.id) ?? { channelId: i.channelId, banner: 'dark' };
      drafts.delete(i.user.id);
      const v = (k) => i.fields.getTextInputValue(k).trim();
      const embed = new Embed()
        .setColor(GREEN).setAuthor({ name: CLUB, iconURL: icon() })
        .setTitle(v('title')).setDescription(v('message'))
        .addFields(
          ...(v('airfield') ? [{ name: '🛬 Airfield', value: v('airfield'), inline: true }] : []),
          ...(v('launch') ? [{ name: '🪢 Launch', value: v('launch'), inline: true }] : []),
          { name: '👨‍✈️ Host', value: `${i.user}`, inline: true },
          ...(v('extra') ? [{ name: '📝 Info', value: v('extra') }] : []),
          { name: '🕐 Opened', value: ts(Date.now()), inline: true },
        )
        .setFooter({ text: 'Press 🙋 if you\'re flying!', iconURL: icon() }).setTimestamp();
      const files = [];
      if (d.image) embed.setImage(d.image);
      else if (BANNERS[d.banner]) { files.push(file(BANNERS[d.banner])); embed.setImage(`attachment://${BANNERS[d.banner]}`); }

      const s = { guildId: i.guildId, hostId: i.user.id, link: d.link, attendees: [], open: true, startedAt: Date.now() };
      const channel = await i.guild.channels.fetch(d.channelId);
      const msg = await channel.send({
        content: d.pingId ? `<@&${d.pingId}>` : undefined, files,
        embeds: [sessionEmbed(embed.toJSON(), s)], components: sessionButtons(s),
        allowedMentions: { roles: d.pingId ? [d.pingId] : [] },
      });
      db.sessions[msg.id] = s; save();
      return i.reply(eph(`🛫 Posted in ${channel}! Press **🛑 Shut down** on it when you close the server.`));
    }

    if (i.isButton() && (id === 'ss_fly' || id === 'ss_close')) {
      const s = db.sessions[i.message.id];
      if (!s?.open) return i.reply(eph('This server session has ended.'));
      if (id === 'ss_fly') {
        const idx = s.attendees.indexOf(i.user.id);
        idx === -1 ? s.attendees.push(i.user.id) : s.attendees.splice(idx, 1);
      } else {
        if (i.user.id !== s.hostId && !i.member.permissions.has(PermissionFlagsBits.ManageMessages))
          return i.reply(eph('❌ Only the host or staff can shut the server down.'));
        s.open = false; s.closedAt = Date.now();
      }
      save();
      const e = sessionEmbed(i.message.embeds[0].toJSON(), s);
      if (!s.open) e.setColor(GREY).setTitle('🛑 Server Closed').setDescription('Thanks for flying! See you next time. 🪂').setFooter({ text: CLUB, iconURL: icon() });
      return i.update({ embeds: [e], components: sessionButtons(s) });
    }

    // ================= /canfly =================
    if (i.isChatInputCommand() && i.commandName === 'canfly') {
      const user = i.options.getUser('user') ?? i.user;
      return i.reply({ embeds: [await canFlyView(i.guild, user.id)], ...(i.options.getBoolean('public') ? {} : { flags: MessageFlags.Ephemeral }) });
    }

    // ================= /checkflight =================
    if (i.isChatInputCommand() && i.commandName === 'checkflight') {
      const channel = i.options.getChannel('channel') ?? i.channel;
      const msg = await channel.send(checkflightPanel(i.guild));
      c.panels.push({ channelId: channel.id, messageId: msg.id }); save();
      const hint = c.roleId && c.durationMs ? '' : `\n⚠️ Don't forget to pick the role and time in <#${c.settingsChannelId}>.`;
      return i.reply(eph(`✈️ Check flight panel posted in ${channel}! It stays there — no need to post it again.${hint}`));
    }

    // ----- panel buttons -----
    if (i.isButton() && id === 'cf_status') return i.reply({ ...(await reviewView(i.guild, i.user.id)), components: [], flags: MessageFlags.Ephemeral });

    if (i.isButton() && id.startsWith('cf_')) {
      if (!isInstructor(i.member)) return i.reply(eph('❌ Only instructors can use this.'));
      if (id === 'cf_pending') return i.reply({ ...pendingView(i.guildId), flags: MessageFlags.Ephemeral });
      if (id === 'cf_submit' && (!c.roleId || !c.durationMs)) return i.reply(eph(`⚠️ Not set up yet — pick the role and time in <#${c.settingsChannelId}>.`));
      const what = {
        cf_submit: ['submit', '✈️ **Who did you fly with?**'], cf_review: ['review', '🔍 **Whose check flights do you want to see?**'],
        cf_require: ['require', '⚠️ **Who needs to do a check flight?**'], cf_solo: ['solo', '🟢 **Who are you clearing for solo today?**'],
        cf_checks: ['checks', '📅 **Who is going on daily checks?**'],
        cf_offchecks: ['offchecks', '🎓 **Who are you signing off checks?**'],
      }[id];
      if (!what) return;
      return i.reply(eph(what[1], { components: [row(new UserSelectMenuBuilder().setCustomId(`pick:${what[0]}`).setPlaceholder('Select a pilot'))] }));
    }

    // ----- pilot picked -----
    if (i.isUserSelectMenu() && id.startsWith('pick:')) {
      if (!isInstructor(i.member)) return i.reply(eph('❌ Only instructors can use this.'));
      const action = id.split(':')[1], user = i.users.first();
      if (action === 'review') return i.update(await reviewView(i.guild, user.id));
      if (['solo', 'checks', 'offchecks'].includes(action)) {
        await i.deferUpdate();
        const problem = await soloAction(action, i.guild, user.id, i.user.id);
        const done = { solo: '🟢 Cleared for solo until midnight.', checks: '📅 Put on daily checks.', offchecks: '🎓 Signed off checks!' }[action];
        return i.editReply({ ...(await reviewView(i.guild, user.id)), content: problem ?? done });
      }
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      const retry = (msg) => i.update({ content: `${msg}\n\n${i.message.content.split('\n\n').at(-1)}`, components: i.message.components });
      if (action === 'submit') {
        if (!c.roleId || !c.durationMs) return retry('⚠️ Not set up yet — see the settings channel.');
        const problem = submitProblem(i.guild, member, user);
        return problem ? retry(problem) : i.showModal(notesModal(user.id, user.displayName));
      }
      if (action === 'require') {
        if (user.bot) return retry('🤖 That\'s a bot — pick a pilot.');
        if (reqs(i.guildId)[user.id]) return retry(`⚠️ ${user} is already required to do a check flight.`);
        return i.showModal(reasonModal(user.id, user.displayName));
      }
    }

    // ----- review buttons -----
    if (i.isButton() && id.startsWith('rv:')) {
      if (!isInstructor(i.member)) return i.reply(eph('❌ Only instructors can use this.'));
      const [, action, ref] = id.split(':');
      if (action === 'submit') {
        if (!c.roleId || !c.durationMs) return i.reply(eph('⚠️ Not set up yet — see the settings channel.'));
        const user = await client.users.fetch(ref), member = await i.guild.members.fetch(ref).catch(() => null);
        const problem = submitProblem(i.guild, member, user);
        return problem ? i.reply(eph(problem)) : i.showModal(notesModal(ref, user.displayName));
      }
      if (action === 'require') return i.showModal(reasonModal(ref, (await client.users.fetch(ref)).displayName));
      await i.deferUpdate();
      if (['solo', 'checks', 'offchecks'].includes(action)) {
        const problem = await soloAction(action, i.guild, ref, i.user.id);
        return i.editReply({ ...(await reviewView(i.guild, ref)), content: problem ?? '✅ Done.' });
      }
      let uid = ref;
      if (action === 'clear') {
        delete reqs(i.guildId)[ref]; pilot(i.guildId, ref).lastCheck = Date.now(); save();
        const m = await i.guild.members.fetch(ref).catch(() => null);
        if (m && c.requiredRoleId) await m.roles.remove(c.requiredRoleId).catch(() => {});
        await logTo(i.guild, new Embed().setColor(GREY).setTitle('🧹 Check requirement cleared').setDescription(`<@${ref}> — by ${i.user}`).setTimestamp());
      } else {
        const f = db.flights.find(x => x.id === Number(ref) && x.status === 'pending');
        if (!f) return i.editReply({ content: 'That check flight is no longer pending.' });
        uid = f.userId;
        if (action === 'signoff') await signOff(f, i.user.id);
        if (action === 'cancel') {
          f.status = 'cancelled'; save();
          await logTo(i.guild, new Embed().setColor(GREY).setTitle(`🗑️ Check flight #${f.id} cancelled`).setDescription(`<@${f.userId}> — by ${i.user}`).setTimestamp());
        }
      }
      await refreshPanels(i.guild);
      return i.editReply(await reviewView(i.guild, uid));
    }

    // ----- submit check flight -----
    if (i.isModalSubmit() && id.startsWith('submit:')) {
      if (!isInstructor(i.member)) return i.reply(eph('❌ Only instructors can use this.'));
      const uid = id.split(':')[1];
      const role = i.guild.roles.cache.get(c.roleId);
      if (!role) return i.reply(eph(`⚠️ The role was deleted — pick a new one in <#${c.settingsChannelId}>.`));
      if (!canManage(i.guild, role.id)) return i.reply(eph('❌ That role is above my role — drag my role higher in **Server Settings → Roles**.'));
      if (pendingFor(i.guildId, uid)) return i.reply(eph('⏳ They already have a check flight in progress.'));

      const f = { id: db.nextId++, guildId: i.guildId, userId: uid, roleId: role.id, loggedBy: i.user.id,
        notes: i.fields.getTextInputValue('notes').trim(), loggedAt: Date.now(), dueAt: Date.now() + c.durationMs, status: 'pending' };
      db.flights.push(f);
      pilot(i.guildId, uid).lastCheck = f.loggedAt;
      if (reqs(i.guildId)[uid]) {
        delete reqs(i.guildId)[uid];
        const m = await i.guild.members.fetch(uid).catch(() => null);
        if (m && c.requiredRoleId) await m.roles.remove(c.requiredRoleId).catch(() => {});
      }
      save();
      const embed = new Embed().setColor(GREEN).setTitle(`✈️ Check flight #${f.id} submitted`)
        .addFields(
          { name: '🧑‍✈️ Pilot', value: `<@${uid}>`, inline: true },
          { name: '👨‍✈️ Instructor', value: `${i.user}`, inline: true },
          { name: '🎖️ Role', value: `${role}`, inline: true },
          { name: '⏱️ Signed off', value: `${ts(f.dueAt, 'F')} (${ts(f.dueAt)})` },
          ...(f.notes ? [{ name: '📝 Notes', value: f.notes }] : []),
        ).setTimestamp();
      await logTo(i.guild, EmbedBuilder.from(embed));
      i.guild.members.fetch(uid).then(m => m.send({ embeds: [new Embed().setColor(GREEN).setAuthor({ name: CLUB, iconURL: icon() })
        .setTitle('✈️ Check flight logged!').setDescription(`${i.user} logged your check flight.\nYou'll get the **${role.name}** role ${ts(f.dueAt)}.`)] })).catch(() => {});
      await (i.isFromMessage() ? i.update({ content: '', embeds: [embed], components: [] }) : i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }));
      return refreshPanels(i.guild);
    }

    // ----- require check flight -----
    if (i.isModalSubmit() && id.startsWith('require:')) {
      if (!isInstructor(i.member)) return i.reply(eph('❌ Only instructors can use this.'));
      const uid = id.split(':')[1];
      const reason = i.fields.getTextInputValue('reason').trim();
      await (i.isFromMessage() ? i.deferUpdate() : i.deferReply({ flags: MessageFlags.Ephemeral }));
      reqs(i.guildId)[uid] = { by: i.user.id, reason, at: Date.now() }; save();
      const member = await i.guild.members.fetch(uid).catch(() => null);
      const notes = [];
      if (member && c.roleId && member.roles.cache.has(c.roleId)) {
        await member.roles.remove(c.roleId, 'Check flight required').then(() => notes.push(`Removed <@&${c.roleId}>`)).catch(() => notes.push('⚠️ Couldn\'t remove their role (my role is too low)'));
      }
      if (member && c.requiredRoleId) {
        await member.roles.add(c.requiredRoleId).then(() => notes.push(`Gave <@&${c.requiredRoleId}>`)).catch(() => notes.push('⚠️ Couldn\'t give the "check required" role'));
      }
      member?.send({ embeds: [new Embed().setColor(AMBER).setAuthor({ name: CLUB, iconURL: icon() }).setTitle('⚠️ Check flight required')
        .setDescription(`${i.user} has asked you to do a check flight with an instructor before flying solo again.${reason ? `\n\n> ${reason}` : ''}`)] }).catch(() => {});
      await logTo(i.guild, new Embed().setColor(AMBER).setTitle('⚠️ Check flight required')
        .setDescription(`<@${uid}> — by ${i.user}${reason ? `\n> ${reason}` : ''}${notes.length ? `\n\n${notes.join(' · ')}` : ''}`).setTimestamp());
      await refreshPanels(i.guild);
      const view = await reviewView(i.guild, uid);
      return i.editReply({ ...view, content: `⚠️ Check flight required.${notes.length ? ` ${notes.join(' · ')}` : ''}` });
    }

    // ================= settings panel =================
    if (id.startsWith('cfg_')) {
      if (!i.member.permissions.has(PermissionFlagsBits.ManageGuild)) return i.reply(eph('❌ You need **Manage Server** to change settings.'));
      const done = async () => { save(); await i.update(['cfg_daily', 'cfg_solo', 'cfg_spl', 'cfg_offdays', 'cfg_spldays'].includes(id) ? soloPanel(i.guild) : settingsPanel(i.guild)); await refreshPanels(i.guild); };
      const okRole = (role) => role.managed || role.id === i.guildId ? '❌ That role can\'t be given out — pick a normal role.'
        : !canManage(i.guild, role.id) ? `❌ ${role} is above my role — drag my role higher in **Server Settings → Roles** first.` : null;

      if (i.isRoleSelectMenu() && id === 'cfg_spl') { c.splRoleId = i.roles.first().id; return done(); } // only read, never given
      if (i.isStringSelectMenu() && id === 'cfg_offdays') { c.offChecksDays = Number(i.values[0]); return done(); }
      if (i.isStringSelectMenu() && id === 'cfg_spldays') { c.splDays = Number(i.values[0]); return done(); }
      const ROLE_KEYS = { cfg_role: 'roleId', cfg_required: 'requiredRoleId', cfg_daily: 'dailyRoleId', cfg_solo: 'soloRoleId' };
      if (i.isRoleSelectMenu() && ROLE_KEYS[id]) {
        const role = i.roles.first(), bad = okRole(role);
        if (bad) return i.reply(eph(bad));
        c[ROLE_KEYS[id]] = role.id;
        return done();
      }
      if (i.isRoleSelectMenu() && id === 'cfg_instructor') { c.instructorRoleId = i.roles.first().id; return done(); }
      if (i.isChannelSelectMenu() && id === 'cfg_log') { c.logChannelId = i.channels.first().id; return done(); }
      if (i.isStringSelectMenu() && id === 'cfg_duration') {
        const val = i.values[0];
        if (val !== 'custom') { c.durationText = val; c.durationMs = parseDuration(val); return done(); }
        return i.showModal(new ModalBuilder().setCustomId('cfg_durationModal').setTitle('⏱️ Custom time').addComponents(
          row(new TextInputBuilder().setCustomId('d').setLabel('e.g. 45m, 36h, 10d, 2w, 1d12h').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20))));
      }
      if (i.isModalSubmit() && id === 'cfg_durationModal') {
        const text = i.fields.getTextInputValue('d').trim().toLowerCase(), ms = parseDuration(text);
        if (!ms) return i.reply(eph('❌ Didn\'t understand that. Try `45m`, `36h`, `10d`, `2w` or `1d12h`.'));
        c.durationText = text; c.durationMs = ms; return done();
      }
    }
  } catch (err) {
    console.error(err);
    const msg = eph(`⚠️ Something went wrong: ${err.message}`);
    if (i.isRepliable()) (i.replied || i.deferred ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

// =====================================================================
// ================= CLUB: licences, progress books, rules, =============
// ================= announcements, moderation ==========================
// =====================================================================
db.warnings ??= {}; db.books ??= {}; db.licences ??= {};

// ----- licences & ratings (the roles already exist — found by name) -----
const LICENCES = ['SPL', 'TMG', 'IFP', 'BI', 'FI(S)', 'FE(S)', 'FI(C)'];
const LICENCE_NAMES = {
  SPL: 'Sailplane Pilot Licence', TMG: 'Touring Motor Glider', IFP: 'Introductory Flight Pilot', BI: 'Basic Instructor',
  'FI(S)': 'Flight Instructor (Sailplanes)', 'FE(S)': 'Flight Examiner (Sailplanes)', 'FI(C)': 'FI(C)',
};
const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
function findLicenceRole(guild, lic) {
  const roles = [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed);
  const esc = lic.replace(/[()]/g, '\\$&');
  return roles.find(r => norm(r.name) === norm(lic))                                   // "FI(S)", "FI (S)", "fi s"
    ?? roles.find(r => new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`, 'i').test(r.name)) // "SPL Holder", "🪪 TMG"
    ?? null;
}
const heldLicences = (guild, member) => LICENCES.filter(l => { const r = findLicenceRole(guild, l); return r && member.roles.cache.has(r.id); });
const licRecords = (gid, uid) => ((db.licences[gid] ??= {})[uid] ??= {});

// ----- progress books -----
const books = (gid) => (db.books[gid] ??= []);
const activeBook = (gid, uid) => books(gid).filter(b => b.userId === uid && b.status === 'active').at(-1);
const bookLine = (gid, b) => `**${b.no}** — issued ${ts(b.at, 'D')} by <@${b.by}>${b.link ? ` · [open](${b.link})` : ''}`;
function fillLink(template, vars) {
  return template.replace(/\{(number|user|username|id|date)\}/g, (_, k) => encodeURIComponent(vars[k] ?? ''));
}

// ----- moderation helpers -----
const warns = (gid, uid) => ((db.warnings[gid] ??= {})[uid] ??= []);
async function modLog(guild, colour, action, fields) {
  const c = cfg(guild.id);
  c.caseNext ??= 1;
  const no = c.caseNext++; save();
  const id = c.modLogId ?? c.logChannelId;
  const ch = id && await guild.channels.fetch(id).catch(() => null);
  if (ch?.isTextBased()) await ch.send({ embeds: [new Embed().setColor(colour).setTitle(`🛡️ Case #${no} — ${action}`)
    .addFields(fields).setFooter({ text: CLUB, iconURL: icon() }).setTimestamp()] }).catch(console.error);
  return no;
}
function hierarchyProblem(i, target) {
  if (!target) return '❌ That person isn\'t in the server.';
  if (target.id === i.user.id) return '❌ You can\'t do that to yourself.';
  if (target.id === client.user.id) return '❌ Nice try. 🙂';
  if (target.id === i.guild.ownerId) return '❌ You can\'t do that to the server owner.';
  if (i.user.id !== i.guild.ownerId && i.member.roles.highest.position <= target.roles.highest.position)
    return '❌ Their highest role is the same as or above yours.';
  if (i.guild.members.me.roles.highest.position <= target.roles.highest.position)
    return '❌ Their role is above mine — drag my role higher in **Server Settings → Roles**.';
  return null;
}

// ----- rules -----
const DEFAULT_RULES = [
  '**1. Be respectful** 🤝\nNo harassment, hate speech, discrimination or personal attacks.',
  '**2. Keep it clean** 🧼\nNo NSFW content and keep swearing to a minimum.',
  '**3. No spam or advertising** 🚫\nNo spam, self-promotion or DM advertising.',
  '**4. Use the right channels** 📂\nKeep conversations in the channel they belong in.',
  '**5. Listen to instructors & the duty team** 👨‍✈️\nOn the airfield, the duty instructor\'s decision is final.',
  '**6. Fly properly** 🪂\nFollow circuits and airfield procedures. No ramming, trolling or griefing.',
  '**7. Be current** ✅\nDon\'t fly solo unless you\'re current — check with `/canfly`.',
  '**8. Follow the Discord ToS & Roblox Community Standards** 📜',
  '**9. Staff decisions are final** 🛡️\nIf you disagree, message a member of staff politely.',
  '\n*Breaking the rules may lead to a warning, timeout, kick or ban.*',
].join('\n\n');

// ----- settings panel 3 (lives in the settings channel) -----
function clubPanel(guild) {
  const c = cfg(guild.id);
  const lic = LICENCES.map(l => { const r = findLicenceRole(guild, l); return `${r ? '✅' : '❌'} **${l}** → ${r ? `${r}` : '*no role found*'}`; }).join('\n');
  const modSel = new ChannelSelectMenuBuilder().setCustomId('p3_modlog').setPlaceholder('🛡️ Mod log channel').addChannelTypes(ChannelType.GuildText);
  if (c.modLogId) modSel.setDefaultChannels(c.modLogId);
  return {
    embeds: [new Embed()
      .setColor(GREEN).setThumbnail(icon()).setTitle('🌲 Club Settings — Licences, Progress Books & Moderation')
      .addFields(
        { name: '🪪 Licence roles (found by name)', value: `${lic}\n*Wrong or missing? Rename the role, then press 🔄.*` },
        { name: '📘 Progress book', value: `**Name:** ${c.bookName ?? 'Progress Book'}\n**Online link (optional):** ${c.bookLink ? `\`${c.bookLink.slice(0, 200)}\`` : '*none — the bot stores the book and makes the Excel file*'}\n**Next number:** PB-${String(c.bookNext ?? 1).padStart(4, '0')}` },
        { name: '🎫 Tickets', value: `Anyone can open one · Open now: **${Object.values(db.tickets ?? {}).filter(t => t.guildId === guild.id && t.open).length}**\nManaged by: ${TICKET_ROLES.map(n => { const r = findLicenceRole(guild, n); return r ? `✅ ${r}` : `❌ *no "${n}" role*`; }).join(' · ')}\nPost the panel with \`/ticket panel\``, inline: false },
        { name: '🛡️ Mod log', value: c.modLogId ? `<#${c.modLogId}>` : (c.logChannelId ? `Using log channel <#${c.logChannelId}>` : 'None'), inline: true },
        { name: '📜 Rules', value: c.rules?.messageId ? `Posted in <#${c.rules.channelId}> — run \`/rules\` to edit` : 'Run `/rules` to post', inline: true },
      )
      .setFooter({ text: `${CLUB} · Manage Server needed to change`, iconURL: icon() })],
    components: [
      row(modSel),
      row(btn('p3_book', 'Progress book name / link', '📘', ButtonStyle.Success), btn('p3_rescan', 'Re-check licence roles', '🔄')),
    ],
  };
}

// ----- commands -----
const LIC_CHOICES = LICENCES.map(l => ({ name: `${l} — ${LICENCE_NAMES[l]}`.slice(0, 100), value: l }));
commands.push(...[
  new SlashCommandBuilder().setName('announce').setDescription('Post an announcement embed')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addChannelOption(o => o.setName('channel').setDescription('Where to post (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addRoleOption(o => o.setName('ping').setDescription('Role to ping'))
    .addBooleanOption(o => o.setName('banner').setDescription('Show the dark green announcement banner (default: yes)'))
    .addStringOption(o => o.setName('image').setDescription('Custom image URL instead of the banner')),
  new SlashCommandBuilder().setName('rules').setDescription('Post or edit the rules embed')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption(o => o.setName('channel').setDescription('Rules channel (default: where they were last posted, or here)').addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder().setName('licence').setDescription('Licences & ratings')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand(s => s.setName('issue').setDescription('Issue a licence or rating')
      .addUserOption(o => o.setName('user').setDescription('Pilot').setRequired(true))
      .addStringOption(o => o.setName('licence').setDescription('Licence / rating').setRequired(true).addChoices(...LIC_CHOICES))
      .addStringOption(o => o.setName('notes').setDescription('Notes (optional)')))
    .addSubcommand(s => s.setName('revoke').setDescription('Revoke a licence or rating')
      .addUserOption(o => o.setName('user').setDescription('Pilot').setRequired(true))
      .addStringOption(o => o.setName('licence').setDescription('Licence / rating').setRequired(true).addChoices(...LIC_CHOICES))
      .addStringOption(o => o.setName('reason').setDescription('Reason (optional)')))
    .addSubcommand(s => s.setName('view').setDescription('See a pilot\'s licences & ratings')
      .addUserOption(o => o.setName('user').setDescription('Pilot').setRequired(true))),
  new SlashCommandBuilder().setName('mod').setDescription('Moderation')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addSubcommand(s => s.setName('warn').setDescription('Warn a member')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason').setRequired(true)))
    .addSubcommand(s => s.setName('warnings').setDescription('See a member\'s warnings')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand(s => s.setName('clearwarnings').setDescription('Clear a member\'s warnings')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand(s => s.setName('timeout').setDescription('Time a member out')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true))
      .addStringOption(o => o.setName('duration').setDescription('e.g. 10m, 1h, 1d (max 28d)').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason')))
    .addSubcommand(s => s.setName('untimeout').setDescription('Remove a timeout')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand(s => s.setName('kick').setDescription('Kick a member')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason')))
    .addSubcommand(s => s.setName('ban').setDescription('Ban a member')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason'))
      .addIntegerOption(o => o.setName('delete').setDescription('Delete their recent messages').addChoices(
        { name: 'Don\'t delete', value: 0 }, { name: 'Last hour', value: 3600 }, { name: 'Last 24 hours', value: 86400 }, { name: 'Last 7 days', value: 604800 })))
    .addSubcommand(s => s.setName('unban').setDescription('Unban a user')
      .addStringOption(o => o.setName('user_id').setDescription('Their user ID').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason')))
    .addSubcommand(s => s.setName('purge').setDescription('Delete recent messages')
      .addIntegerOption(o => o.setName('amount').setDescription('How many (1–100)').setRequired(true).setMinValue(1).setMaxValue(100))
      .addUserOption(o => o.setName('user').setDescription('Only messages from this member')))
    .addSubcommand(s => s.setName('slowmode').setDescription('Set slowmode in this channel')
      .addIntegerOption(o => o.setName('seconds').setDescription('0 to turn off').setRequired(true).setMinValue(0).setMaxValue(21600)))
    .addSubcommand(s => s.setName('lock').setDescription('Stop everyone sending messages in a channel')
      .addChannelOption(o => o.setName('channel').setDescription('Default: here').addChannelTypes(ChannelType.GuildText))
      .addStringOption(o => o.setName('reason').setDescription('Reason')))
    .addSubcommand(s => s.setName('unlock').setDescription('Unlock a channel')
      .addChannelOption(o => o.setName('channel').setDescription('Default: here').addChannelTypes(ChannelType.GuildText))),
].map(c => c.toJSON()));

// ----- handler -----
const clubDrafts = new Map();
client.on('interactionCreate', async (i) => {
  if (!i.inGuild()) return;
  const c = cfg(i.guildId);
  const id = i.customId ?? '';
  const cmd = i.isChatInputCommand() ? i.commandName : null;
  if (!['announce', 'rules', 'licence', 'mod'].includes(cmd) && !/^(ann_|rules_|p3_)/.test(id)) return;
  try {
    // ================= /announce =================
    if (cmd === 'announce') {
      clubDrafts.set(`ann:${i.user.id}`, { channelId: (i.options.getChannel('channel') ?? i.channel).id, pingId: i.options.getRole('ping')?.id,
        banner: i.options.getBoolean('banner') ?? true, image: i.options.getString('image') });
      return i.showModal(new ModalBuilder().setCustomId('ann_modal').setTitle('📢 Announcement').addComponents(
        row(new TextInputBuilder().setCustomId('title').setLabel('Title').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(256)),
        row(new TextInputBuilder().setCustomId('message').setLabel('Message').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(3800).setPlaceholder('Supports **markdown** and new lines')),
        row(new TextInputBuilder().setCustomId('footer').setLabel('Footer (optional)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200)),
      ));
    }
    if (i.isModalSubmit() && id === 'ann_modal') {
      const d = clubDrafts.get(`ann:${i.user.id}`) ?? { channelId: i.channelId, banner: true };
      clubDrafts.delete(`ann:${i.user.id}`);
      const embed = new Embed().setColor(GREEN).setAuthor({ name: CLUB, iconURL: icon() })
        .setTitle(i.fields.getTextInputValue('title')).setDescription(i.fields.getTextInputValue('message'))
        .setFooter({ text: i.fields.getTextInputValue('footer') || `Posted by ${i.member.displayName}`, iconURL: i.user.displayAvatarURL() }).setTimestamp();
      const files = [];
      if (d.image) embed.setImage(d.image);
      else if (d.banner) { files.push(file('banner-announcement.png')); embed.setImage('attachment://banner-announcement.png'); }
      const channel = await i.guild.channels.fetch(d.channelId);
      await channel.send({ content: d.pingId ? `<@&${d.pingId}>` : undefined, embeds: [embed], files, allowedMentions: { roles: d.pingId ? [d.pingId] : [] } });
      return i.reply(eph(`📢 Posted in ${channel}!`));
    }

    // ================= /rules =================
    if (cmd === 'rules') {
      const channel = i.options.getChannel('channel') ?? (c.rules?.channelId && await i.guild.channels.fetch(c.rules.channelId).catch(() => null)) ?? i.channel;
      clubDrafts.set(`rules:${i.user.id}`, channel.id);
      return i.showModal(new ModalBuilder().setCustomId('rules_modal').setTitle('📜 Club rules').addComponents(
        row(new TextInputBuilder().setCustomId('title').setLabel('Title').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(256)
          .setValue(c.rules?.title ?? '📜 BVGC Server Rules')),
        row(new TextInputBuilder().setCustomId('text').setLabel('Rules').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000)
          .setValue((c.rules?.text ?? DEFAULT_RULES).slice(0, 4000))),
      ));
    }
    if (i.isModalSubmit() && id === 'rules_modal') {
      const channelId = clubDrafts.get(`rules:${i.user.id}`) ?? i.channelId;
      clubDrafts.delete(`rules:${i.user.id}`);
      const title = i.fields.getTextInputValue('title'), text = i.fields.getTextInputValue('text');
      const channel = await i.guild.channels.fetch(channelId);
      const payload = { embeds: [new Embed().setColor(GREEN).setAuthor({ name: CLUB, iconURL: icon() })
        .setTitle(title).setDescription(text).setImage('attachment://banner-rules.png')
        .setFooter({ text: 'Last updated', iconURL: icon() }).setTimestamp()], files: [file('banner-rules.png')] };
      const old = c.rules?.channelId === channel.id && c.rules.messageId && await channel.messages.fetch(c.rules.messageId).catch(() => null);
      const msg = old ? await old.edit({ ...payload, attachments: [] }) : await channel.send(payload);
      c.rules = { title, text, channelId: channel.id, messageId: msg.id }; save();
      await refreshPanels(i.guild);
      return i.reply(eph(old ? `📜 Rules updated in ${channel}.` : `📜 Rules posted in ${channel}. Run \`/rules\` again any time to edit them.`));
    }

    // ================= /licence =================
    if (cmd === 'licence') {
      if (!isInstructor(i.member)) return i.reply(eph('❌ Only instructors can do this.'));
      const sub = i.options.getSubcommand(), user = i.options.getUser('user');
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      if (sub === 'view') {
        const held = member ? heldLicences(i.guild, member) : [];
        const rec = licRecords(i.guildId, user.id);
        const lines = LICENCES.map(l => {
          const r = rec[l], has = held.includes(l);
          if (has) return `✅ **${l}** — ${LICENCE_NAMES[l]}${r?.at ? `\n> No. \`${r.no}\` · ${ts(r.at, 'D')} by <@${r.by}>` : '\n> *issued before the bot*'}`;
          if (r?.revokedAt) return `🚫 **${l}** — revoked ${ts(r.revokedAt, 'D')}${r.reason ? ` (${r.reason})` : ''}`;
          return null;
        }).filter(Boolean);
        return i.reply({ flags: MessageFlags.Ephemeral, embeds: [new Embed().setColor(GREEN).setTitle('🪪 Licences & ratings')
          .setAuthor({ name: user.displayName, iconURL: user.displayAvatarURL() }).setThumbnail(user.displayAvatarURL({ size: 256 }))
          .setDescription(lines.join('\n') || '*None yet*').setFooter({ text: CLUB, iconURL: icon() })] });
      }
      const lic = i.options.getString('licence'), role = findLicenceRole(i.guild, lic);
      if (!member) return i.reply(eph('❌ That person isn\'t in the server.'));
      if (user.bot) return i.reply(eph('🤖 Bots can\'t hold licences.'));
      if (!role) return i.reply(eph(`❌ I can't find a role called **${lic}**. Check the role name, then press 🔄 in the settings channel.`));
      if (!canManage(i.guild, role.id)) return i.reply(eph(`❌ ${role} is above my role — drag my role higher in **Server Settings → Roles**.`));
      const rec = licRecords(i.guildId, user.id);

      if (sub === 'issue') {
        if (member.roles.cache.has(role.id)) return i.reply(eph(`✅ ${user} already holds **${lic}**.`));
        await member.roles.add(role, `${lic} issued by ${i.user.tag}`);
        c.licNext ??= {}; c.licNext[lic] = (c.licNext[lic] ?? 0) + 1;
        const no = `BVGC-${norm(lic).toUpperCase()}-${String(c.licNext[lic]).padStart(4, '0')}`;
        const notes = i.options.getString('notes') ?? '';
        rec[lic] = { no, by: i.user.id, at: Date.now(), notes };
        if (lic === 'SPL') pilot(i.guildId, user.id).lastCheck ??= Date.now(); // starts the annual SPL check clock
        save();
        const embed = new Embed().setColor(BRIGHT).setAuthor({ name: CLUB, iconURL: icon() })
          .setTitle(`🪪 ${lic} — ${LICENCE_NAMES[lic]}`).setThumbnail(user.displayAvatarURL({ size: 256 }))
          .setDescription(`Congratulations ${user}! 🎉`)
          .addFields(
            { name: '🧑‍✈️ Holder', value: `${user}`, inline: true },
            { name: '👨‍✈️ Issued by', value: `${i.user}`, inline: true },
            { name: '🔢 Number', value: `\`${no}\``, inline: true },
            { name: '📅 Issued', value: ts(Date.now(), 'D'), inline: true },
            ...(notes ? [{ name: '📝 Notes', value: notes }] : []),
          ).setImage('attachment://banner-licence.png').setFooter({ text: 'Blue skies! ☀️', iconURL: icon() }).setTimestamp();
        await i.reply({ embeds: [embed], files: [file('banner-licence.png')] });
        member.send({ embeds: [EmbedBuilder.from(embed)], files: [file('banner-licence.png')] }).catch(() => {});
        await logTo(i.guild, new Embed().setColor(BRIGHT).setTitle(`🪪 ${lic} issued`).setDescription(`${user} — by ${i.user} · \`${no}\``).setTimestamp());
        return refreshPanels(i.guild);
      }
      if (sub === 'revoke') {
        if (!member.roles.cache.has(role.id)) return i.reply(eph(`${user} doesn't hold **${lic}**.`));
        const reason = i.options.getString('reason') ?? '';
        await member.roles.remove(role, `${lic} revoked by ${i.user.tag}`);
        rec[lic] = { ...(rec[lic] ?? {}), revokedAt: Date.now(), revokedBy: i.user.id, reason }; save();
        dm(member, RED, `🚫 ${lic} revoked`, `Your **${lic}** has been revoked by ${i.user}.${reason ? `\n> ${reason}` : ''}`);
        await logTo(i.guild, new Embed().setColor(RED).setTitle(`🚫 ${lic} revoked`).setDescription(`${user} — by ${i.user}${reason ? `\n> ${reason}` : ''}`).setTimestamp());
        await refreshPanels(i.guild);
        return i.reply(eph(`🚫 Revoked **${lic}** from ${user}.`));
      }
    }

    // ================= /mod =================
    if (cmd === 'mod') {
      const sub = i.options.getSubcommand();
      const need = { kick: 'KickMembers', ban: 'BanMembers', unban: 'BanMembers', purge: 'ManageMessages', slowmode: 'ManageChannels', lock: 'ManageChannels', unlock: 'ManageChannels' }[sub] ?? 'ModerateMembers';
      if (!i.member.permissions.has(PermissionFlagsBits[need])) return i.reply(eph(`❌ You need the **${need.replace(/([A-Z])/g, ' $1').trim()}** permission.`));
      const user = i.options.getUser('user');
      const member = user && await i.guild.members.fetch(user.id).catch(() => null);
      const reason = i.options.getString('reason') || 'No reason given';
      const done = (text) => i.reply(eph(text));

      if (sub === 'warnings') {
        const list = warns(i.guildId, user.id);
        return i.reply({ flags: MessageFlags.Ephemeral, embeds: [new Embed().setColor(list.length ? AMBER : GREEN)
          .setTitle(`⚠️ Warnings — ${user.displayName} (${list.length})`).setThumbnail(user.displayAvatarURL())
          .setDescription(list.map((w, n) => `**${n + 1}.** ${ts(w.at, 'd')} by <@${w.by}>\n> ${w.reason}`).join('\n').slice(0, 4000) || 'No warnings. 🌤️')] });
      }
      if (sub === 'clearwarnings') {
        const n = warns(i.guildId, user.id).length; db.warnings[i.guildId][user.id] = []; save();
        await modLog(i.guild, GREY, 'Warnings cleared', [{ name: 'User', value: `${user}`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }, { name: 'Cleared', value: `${n}`, inline: true }]);
        return done(`🧹 Cleared ${n} warning(s) for ${user}.`);
      }
      if (sub === 'purge') {
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const amount = i.options.getInteger('amount');
        let msgs = await i.channel.messages.fetch({ limit: 100 });
        if (user) msgs = msgs.filter(m => m.author.id === user.id);
        const deleted = await i.channel.bulkDelete([...msgs.values()].slice(0, amount), true);
        await modLog(i.guild, GREY, 'Purge', [{ name: 'Channel', value: `${i.channel}`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }, { name: 'Deleted', value: `${deleted.size}${user ? ` from ${user}` : ''}`, inline: true }]);
        return i.editReply(`🧹 Deleted **${deleted.size}** message(s).${deleted.size < amount ? ' *(Messages older than 14 days can\'t be bulk deleted.)*' : ''}`);
      }
      if (sub === 'slowmode') {
        const sec = i.options.getInteger('seconds');
        await i.channel.setRateLimitPerUser(sec, `By ${i.user.tag}`);
        await modLog(i.guild, GREY, 'Slowmode', [{ name: 'Channel', value: `${i.channel}`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }, { name: 'Set to', value: sec ? `${sec}s` : 'Off', inline: true }]);
        return done(sec ? `🐢 Slowmode set to **${sec}s**.` : '🐇 Slowmode off.');
      }
      if (sub === 'lock' || sub === 'unlock') {
        const ch = i.options.getChannel('channel') ?? i.channel, lock = sub === 'lock';
        await ch.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: lock ? false : null }, { reason: `${sub} by ${i.user.tag}` });
        await ch.send({ embeds: [new Embed().setColor(lock ? RED : GREEN).setTitle(lock ? '🔒 Channel locked' : '🔓 Channel unlocked')
          .setDescription(lock ? reason : 'You can chat again.').setFooter({ text: CLUB, iconURL: icon() })] });
        await modLog(i.guild, lock ? RED : GREEN, lock ? 'Lock' : 'Unlock', [{ name: 'Channel', value: `${ch}`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }, ...(lock ? [{ name: 'Reason', value: reason }] : [])]);
        return done(`${lock ? '🔒 Locked' : '🔓 Unlocked'} ${ch}.`);
      }
      if (sub === 'unban') {
        const uid = i.options.getString('user_id').replace(/\D/g, '');
        const ok = await i.guild.members.unban(uid, reason).then(() => true).catch(() => false);
        if (!ok) return done('❌ Couldn\'t unban — check the user ID, and that they\'re actually banned.');
        await modLog(i.guild, GREEN, 'Unban', [{ name: 'User', value: `<@${uid}> (\`${uid}\`)`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }, { name: 'Reason', value: reason }]);
        return done(`✅ Unbanned <@${uid}>.`);
      }

      // actions on a member
      if (sub === 'ban' && !member) { // not in the server any more — ban by ID
        await i.guild.members.ban(user.id, { reason, deleteMessageSeconds: i.options.getInteger('delete') ?? 0 });
        const no = await modLog(i.guild, RED, 'Ban', [{ name: 'User', value: `${user} (\`${user.id}\`)`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }, { name: 'Reason', value: reason }]);
        return done(`🔨 Banned ${user}. (Case #${no})`);
      }
      const bad = hierarchyProblem(i, member);
      if (bad) return done(bad);
      const base = [{ name: 'User', value: `${user} (\`${user.id}\`)`, inline: true }, { name: 'Moderator', value: `${i.user}`, inline: true }];

      if (sub === 'warn') {
        const list = warns(i.guildId, user.id);
        list.push({ by: i.user.id, reason, at: Date.now() }); save();
        dm(member, AMBER, '⚠️ You\'ve been warned', `You received a warning in **${i.guild.name}**.\n> ${reason}\n\nThis is warning **#${list.length}**.`);
        const no = await modLog(i.guild, AMBER, 'Warn', [...base, { name: 'Total warnings', value: `${list.length}`, inline: true }, { name: 'Reason', value: reason }]);
        return done(`⚠️ Warned ${user} — that's warning **#${list.length}**. (Case #${no})`);
      }
      if (sub === 'timeout') {
        const ms = parseDuration(i.options.getString('duration'));
        if (!ms || ms > 28 * DAY) return done('❌ Use a duration like `10m`, `1h` or `1d` (max `28d`).');
        await member.timeout(ms, reason);
        dm(member, AMBER, '⏳ You\'ve been timed out', `You've been timed out in **${i.guild.name}** for **${human(ms)}**.\n> ${reason}`);
        const no = await modLog(i.guild, AMBER, 'Timeout', [...base, { name: 'Duration', value: human(ms), inline: true }, { name: 'Reason', value: reason }]);
        return done(`⏳ Timed out ${user} for **${human(ms)}**. (Case #${no})`);
      }
      if (sub === 'untimeout') {
        await member.timeout(null, `By ${i.user.tag}`);
        const no = await modLog(i.guild, GREEN, 'Timeout removed', base);
        return done(`✅ Removed ${user}'s timeout. (Case #${no})`);
      }
      if (sub === 'kick') {
        await member.send({ embeds: [new Embed().setColor(RED).setAuthor({ name: CLUB, iconURL: icon() }).setTitle('👢 You\'ve been kicked').setDescription(`> ${reason}`)] }).catch(() => {});
        await member.kick(reason);
        const no = await modLog(i.guild, RED, 'Kick', [...base, { name: 'Reason', value: reason }]);
        return done(`👢 Kicked ${user}. (Case #${no})`);
      }
      if (sub === 'ban') {
        await member.send({ embeds: [new Embed().setColor(RED).setAuthor({ name: CLUB, iconURL: icon() }).setTitle('🔨 You\'ve been banned').setDescription(`> ${reason}`)] }).catch(() => {});
        await i.guild.members.ban(member, { reason, deleteMessageSeconds: i.options.getInteger('delete') ?? 0 });
        const no = await modLog(i.guild, RED, 'Ban', [...base, { name: 'Reason', value: reason }]);
        return done(`🔨 Banned ${user}. (Case #${no})`);
      }
    }

    // ================= settings panel 3 =================
    if (id.startsWith('p3_')) {
      if (!i.member.permissions.has(PermissionFlagsBits.ManageGuild)) return i.reply(eph('❌ You need **Manage Server** to change settings.'));
      if (i.isChannelSelectMenu() && id === 'p3_modlog') { c.modLogId = i.channels.first().id; save(); return i.update(clubPanel(i.guild)); }
      if (i.isButton() && id === 'p3_rescan') { await i.guild.roles.fetch(); return i.update(clubPanel(i.guild)); }
      if (i.isButton() && id === 'p3_book') {
        const link = new TextInputBuilder().setCustomId('link').setLabel('Link (use {number} {user} {username} {id})').setStyle(TextInputStyle.Paragraph)
          .setRequired(false).setMaxLength(1000).setPlaceholder('https://docs.google.com/... — leave empty to remove');
        if (c.bookLink) link.setValue(c.bookLink);
        return i.showModal(new ModalBuilder().setCustomId('p3_bookModal').setTitle('📘 Progress book').addComponents(
          row(new TextInputBuilder().setCustomId('name').setLabel('Name').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60).setValue(c.bookName ?? 'Progress Book')),
          row(link),
        ));
      }
      if (i.isModalSubmit() && id === 'p3_bookModal') {
        const link = i.fields.getTextInputValue('link').trim();
        if (link && !/^https?:\/\//i.test(link)) return i.reply(eph('❌ The link needs to start with `https://`'));
        c.bookName = i.fields.getTextInputValue('name').trim(); c.bookLink = link || null; save();
        return i.update(clubPanel(i.guild));
      }
    }
  } catch (err) {
    console.error(err);
    const msg = eph(`⚠️ Something went wrong: ${err.message}`);
    if (i.isRepliable()) (i.replied || i.deferred ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

// =====================================================================
// ================= TRAINING RECORDS: log book + progress book =========
// ================= (stored by the bot, filled in by BI+) ==============
// ================= and TICKETS ========================================
// =====================================================================
const { SYLLABUS, ITEMS, ITEM, PRE_SOLO } = require('./syllabus');
const { buildProgressBook, buildLogBook, CAPACITIES, LAUNCHES } = require('./excel');
db.logbook ??= {}; db.tickets ??= {};

// ----- who can do what -----
// BI+  = BI(S), FI(S), FE(S), FI(C), CFI, the instructor role from settings, or Manage Roles
// FI+  = FI(S), FE(S), FI(C), CFI, or Manage Server
const hasLic = (m, lics) => lics.some(l => { const r = findLicenceRole(m.guild, l); return r && m.roles.cache.has(r.id); });
function isBIPlus(m) {
  const c = cfg(m.guild.id);
  return m.permissions.has(PermissionFlagsBits.ManageRoles) || (!!c.instructorRoleId && m.roles.cache.has(c.instructorRoleId)) || hasLic(m, ['BI', 'FI(S)', 'FE(S)', 'FI(C)', 'CFI']);
}
const isFIPlus = (m) => m.permissions.has(PermissionFlagsBits.ManageGuild) || hasLic(m, ['FI(S)', 'FE(S)', 'FI(C)', 'CFI']);
// anyone can open a ticket; members with the Committee Member or CFI role (found by name) manage them
const TICKET_ROLES = ['Committee Member', 'CFI'];
const ticketStaffRoles = (guild) => TICKET_ROLES.map(n => findLicenceRole(guild, n)).filter(Boolean);

// ----- small helpers -----
async function nameOf(guild, id) {
  if (!id) return '';
  const m = await guild.members.fetch(id).catch(() => null);
  if (m) return m.displayName;
  const u = await client.users.fetch(id).catch(() => null);
  return u?.username ?? 'Unknown';
}
function parseDate(str) { // "today", "yesterday", "27/11/2026", "27/11/26", "2026-11-27" -> ms (midday UTC)
  if (!str || /^today$/i.test(str)) return Date.UTC(...londonDate().split('-').map((v, k) => k === 1 ? v - 1 : +v), 12);
  if (/^yesterday$/i.test(str)) return parseDate() - DAY;
  let d, mo, y, m;
  if ((m = str.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) [, d, mo, y] = m;
  else if ((m = str.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, mo, d] = m;
  else return null;
  y = +y < 100 ? 2000 + +y : +y;
  const ms = Date.UTC(y, mo - 1, d, 12);
  const back = new Date(ms);
  if (back.getUTCDate() !== +d || back.getUTCMonth() !== mo - 1 || ms > Date.now() + DAY) return null;
  return ms;
}
function parseMinutes(str) { // "25", "25m", "1:05", "1h5", "1h 05m", "1.5h"
  const s = str.toLowerCase().replace(/\s+/g, '');
  let m;
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return +m[1] * 60 + +m[2];
  if ((m = s.match(/^(\d+(?:\.\d+)?)h(?:(\d+)m?)?$/))) return Math.round(+m[1] * 60) + +(m[2] ?? 0);
  if ((m = s.match(/^(\d+)m?$/))) return +m[1];
  return null;
}
const hm = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const dmy = (ms) => new Date(ms).toLocaleDateString('en-GB', { timeZone: 'UTC' });
const xlsx = (buf, name) => new AttachmentBuilder(Buffer.from(buf), { name });
const safe = (t) => t.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 40);

// ===================== RECORD FILES: download → edit in Excel → upload =====================
// The club keeps each student's log book and progress book as Excel files (every version is kept).
// /logbook student → get the saved file · /logbook student upload:file → save the edited file. Same for /progressbook.
const ExcelJS = require('exceljs');
const RECORDS_DIR = path.join(DATA_DIR, 'records');
db.recordFiles ??= {};
// unique per file, so two saves in the same second never share (or delete) each other's file
const stamp = () => `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${Math.random().toString(36).slice(2, 7)}`;
function storeFile(gid, uid, name, buf) {
  const dir = path.join(RECORDS_DIR, gid, uid);
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  fs.writeFileSync(f, Buffer.from(buf));
  return path.relative(DATA_DIR, f);
}
const readStored = (rel) => fs.readFileSync(path.join(DATA_DIR, rel));
const KEEP_VERSIONS = Math.max(1, Number(process.env.KEEP_VERSIONS) || 10); // older versions are deleted to save disk space
function addVersion(list, entry) {
  list.push(entry);
  while (list.length > KEEP_VERSIONS) {
    const old = list.shift();
    try { fs.unlinkSync(path.join(DATA_DIR, old.file)); } catch {}
  }
}

// ---- reading cells from an uploaded sheet ----
const cellText = (cell) => String(cell?.text ?? '').trim();
function cellDate(v) {
  if (v && typeof v === 'object' && 'result' in v) v = v.result;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number' && v > 20000) return Math.round((v - 25569) * DAY);
  if (typeof v === 'string' && v.trim()) return parseDate(v.trim());
  return null;
}
function cellMinutes(v) {
  if (v && typeof v === 'object' && 'result' in v) v = v.result;
  if (v instanceof Date) return Math.round((v.getTime() - Date.UTC(1899, 11, 30)) / 6e4);
  if (typeof v === 'number') return Math.round(v * 1440);
  if (typeof v === 'string' && v.trim()) return parseMinutes(v.trim());
  return null;
}
async function loadWorkbook(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
}
function coverValue(wb, label) {
  const ws = wb.getWorksheet('Cover');
  let out = '';
  ws?.eachRow(r => { if (cellText(r.getCell(2)).toLowerCase() === label.toLowerCase()) out = cellText(r.getCell(3)); });
  return out;
}

// ===================== LOG BOOK =====================
const logs = (gid, uid) => ((db.logbook[gid] ??= {})[uid] ??= []);
const logRec = (gid, uid) => (((db.recordFiles[gid] ??= {})[uid] ??= {}).logbook ??= { versions: [] });
function logTotals(entries) {
  const sum = (f) => entries.filter(f).reduce((t, e) => t + (e.minutes || 0), 0);
  return {
    flights: entries.length, all: sum(() => true),
    p1: sum(e => (e.capacity ?? '').startsWith('P1')), p2: sum(e => (e.capacity ?? '').startsWith('P2')),
    launches: Object.fromEntries(LAUNCHES.map(l => [l, entries.filter(e => e.launch === l).length])),
    last: entries.reduce((m, e) => Math.max(m, e.date || 0), 0),
  };
}
async function parseLogBook(buf) {
  const wb = await loadWorkbook(buf);
  const ws = wb.getWorksheet('Log Book');
  if (!ws) throw new Error('That file doesn\'t look like a BVGC log book — it has no **Log Book** sheet.');
  const entries = [];
  ws.eachRow((r, n) => {
    if (n < 5) return;
    const date = cellDate(r.getCell(2).value), glider = cellText(r.getCell(3)), minutes = cellMinutes(r.getCell(8).value);
    if (!date && !glider && !minutes) return;
    entries.push({ no: entries.length + 1, date, glider, reg: cellText(r.getCell(4)), capacity: cellText(r.getCell(5)), launch: cellText(r.getCell(6)),
      site: cellText(r.getCell(7)), minutes: minutes || 0, instructor: cellText(r.getCell(9)), remarks: cellText(r.getCell(10)), by: cellText(r.getCell(11)) });
  });
  return { entries, pilot: coverValue(wb, 'Pilot') };
}
async function logbookBuffer(guild, uid) {
  const rec = logRec(guild.id, uid);
  if (rec.versions.length) return readStored(rec.versions.at(-1).file);
  // first time: make the book (with any flights the bot already holds)
  const user = await client.users.fetch(uid);
  const entries = [];
  for (const e of logs(guild.id, uid)) entries.push({ ...e, instructor: e.instructor ?? await nameOf(guild, e.instructorId), by: typeof e.by === 'string' && !/^\d+$/.test(e.by) ? e.by : await nameOf(guild, e.by) });
  const buf = Buffer.from(await buildLogBook({ pilot: await nameOf(guild, uid), discord: `@${user.username}`, entries }));
  addVersion(rec.versions, { file: storeFile(guild.id, uid, `logbook-${stamp()}.xlsx`, buf), at: Date.now(), by: client.user.id, note: 'created' }); save();
  return buf;
}
function logSummary(user, uid, gid) {
  const list = logs(gid, uid), t = logTotals(list), rec = logRec(gid, uid), last = rec.versions.at(-1);
  const recent = list.slice(-5).reverse().map(e => `${e.date ? dmy(e.date) : '—'} · **${e.glider || '?'}** · ${(e.capacity || '').split(' ')[0] || '—'} · ${e.launch || '—'} · **${hm(e.minutes)}**`);
  return new Embed().setTitle('📗 Log Book')
    .setAuthor({ name: `${user.displayName} (@${user.username})`, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '✈️ Flights', value: `${t.flights}`, inline: true },
      { name: '⏱️ Total', value: hm(t.all), inline: true },
      { name: '🧑‍✈️ P1 / P2', value: `${hm(t.p1)} / ${hm(t.p2)}`, inline: true },
      { name: '🚀 Launches', value: Object.entries(t.launches).filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join(' · ') || '—', inline: true },
      { name: '🕐 Last flight', value: t.last ? dmy(t.last) : '—', inline: true },
      { name: '💾 Saved', value: last ? `${ts(last.at, 'R')}${last.by && last.by !== client.user.id ? ` by <@${last.by}>` : ''}` : '—', inline: true },
      ...(recent.length ? [{ name: 'Latest flights', value: recent.join('\n').slice(0, 1024) }] : []),
    );
}

// ===================== PROGRESS BOOK =====================
const ST = { briefed: '🔵 Briefed', taught: '🟡 Taught', satisfactory: '✅ Satisfactory' };
const itemStatus = (book, key) => { const p = book?.progress?.[key]; return p?.satisfactory ? 'satisfactory' : p?.taught ? 'taught' : p?.briefed ? 'briefed' : null; };
const ICON = { satisfactory: '✅', taught: '🟡', briefed: '🔵', null: '⬜' };
function sectionCount(book, s) { return s.items.filter(it => itemStatus(book, it.key) === 'satisfactory').length; }
const doneCount = (book) => ITEMS.filter(it => itemStatus(book, it.key) === 'satisfactory').length;
function soloReady(book) {
  const full = (id) => { const s = SYLLABUS.find(x => x.id === id); return sectionCount(book, s) === s.items.length; };
  return PRE_SOLO.every(full) && (full('11a') || full('11b'));
}
async function issueBook(guild, uid, by, { link, notes = '', fresh = false } = {}) {
  const c = cfg(guild.id), user = await client.users.fetch(uid);
  c.bookNext ??= 1;
  const no = `PB-${String(c.bookNext++).padStart(4, '0')}`;
  const prev = activeBook(guild.id, uid);
  if (prev) prev.status = 'replaced';
  const url = link ?? (c.bookLink ? fillLink(c.bookLink, { number: no, user: user.displayName, username: user.username, id: uid, date: londonDate() }) : null);
  const b = { no, userId: uid, by, at: Date.now(), link: url, notes, status: 'active', versions: [],
    started: (!fresh && prev?.started) || Date.now(),
    progress: !fresh && prev?.progress ? structuredClone(prev.progress) : {},
    theory: !fresh && prev?.theory ? structuredClone(prev.theory) : [] };
  books(guild.id).push(b); save();
  return { book: b, prev };
}
async function buildBookFromData(guild, book) {
  const user = await client.users.fetch(book.userId);
  const names = {};
  const nm = async (id) => (names[id] ??= await nameOf(guild, id));
  const progress = {};
  for (const [key, p] of Object.entries(book.progress ?? {})) {
    progress[key] = {};
    for (const st of ['briefed', 'taught', 'satisfactory']) if (p[st]) progress[key][st] = { name: p[st].name ?? await nm(p[st].by), at: p[st].at };
  }
  const theory = [];
  for (const t of book.theory ?? []) theory.push({ at: t.at, text: t.text, name: t.name ?? await nm(t.by) });
  return Buffer.from(await buildProgressBook({ bookNo: book.no, pilot: await nm(book.userId), discord: `@${user.username}`,
    started: book.started, issuedBy: await nm(book.by), issuedAt: book.at, progress, theory }));
}
async function progressBuffer(guild, book) {
  book.versions ??= [];
  if (book.versions.length) return readStored(book.versions.at(-1).file);
  const buf = await buildBookFromData(guild, book);
  addVersion(book.versions, { file: storeFile(guild.id, book.userId, `progressbook-${book.no}-${stamp()}.xlsx`, buf), at: Date.now(), by: client.user.id, note: 'created' }); save();
  return buf;
}
async function parseProgressBook(buf) {
  const wb = await loadWorkbook(buf);
  const ws = wb.getWorksheet('Training Record');
  if (!ws) throw new Error('That file doesn\'t look like a BVGC progress book — it has no **Training Record** sheet.');
  const progress = {};
  let sec = null, k = 0;
  ws.eachRow((r, n) => {
    if (n < 6) return;
    const a = cellText(r.getCell(1));
    const head = a.match(/^(?:Exercise\s+(\S+)|Optional)\s*·/);
    if (head) { sec = SYLLABUS.find(s => s.id === (head[1] ?? 'opt')); k = 0; return; }
    if (!sec) return;
    const it = sec.items[k++];
    if (!it) return;
    const stage = (nameCol, dateCol) => {
      const name = cellText(r.getCell(nameCol)), at = cellDate(r.getCell(dateCol).value);
      return name || at ? { name, at } : null;
    };
    const p = { briefed: stage(4, 5), taught: stage(6, 7), satisfactory: stage(8, 9) };
    if (p.briefed || p.taught || p.satisfactory) progress[it.key] = Object.fromEntries(Object.entries(p).filter(([, v]) => v));
  });
  const theory = [];
  wb.getWorksheet('Theory & Notes')?.eachRow((r, n) => {
    if (n < 5) return;
    const text = cellText(r.getCell(2));
    if (text) theory.push({ at: cellDate(r.getCell(1).value), text, name: cellText(r.getCell(3)) });
  });
  return { progress, theory, bookNo: coverValue(wb, 'Book number') };
}
function progressSummary(user, book, c) {
  const name = c.bookName ?? 'Progress Book';
  const e = new Embed().setAuthor({ name: `${user.displayName} (@${user.username})`, iconURL: user.displayAvatarURL() }).setThumbnail(user.displayAvatarURL({ size: 256 }));
  if (!book) return e.setTitle(`📘 ${name}`).setDescription('*No progress book yet.*');
  const lines = SYLLABUS.map(s => {
    const n = sectionCount(book, s), tot = s.items.length, pre = PRE_SOLO.includes(s.id) || s.id === '11a' || s.id === '11b';
    const f = Math.round((n / tot) * 8);
    return `\`${'█'.repeat(f)}${'░'.repeat(8 - f)}\` ${pre ? '**' : ''}Ex ${s.id === 'opt' ? 'opt' : s.id}${pre ? '**' : ''} ${s.title} — ${n}/${tot}${n === tot ? ' ✅' : ''}`;
  });
  const last = book.versions?.at(-1);
  return e.setTitle(`📘 ${name} ${book.no}`).setDescription(lines.join('\n').slice(0, 4000))
    .addFields(
      { name: '📊 Satisfactory', value: `${bar(doneCount(book) / ITEMS.length)} (${doneCount(book)}/${ITEMS.length})` },
      { name: '🪂 Solo', value: soloReady(book) ? '✅ **Solo ready** — all pre-solo exercises satisfactory' : 'Not yet — needs Ex 1-5, 6-8, 9-10, 12 and one launch type', inline: true },
      { name: '💾 Saved', value: last ? `${ts(last.at, 'R')}${last.by && last.by !== client.user.id ? ` by <@${last.by}>` : ''}` : '—', inline: true },
    ).setFooter({ text: `${CLUB} · bold = needed before solo`, iconURL: icon() });
}

// ===================== TICKETS =====================
const TICKET_TYPES = {
  support: { label: 'General support', emoji: '🛠️', desc: 'Questions or help with the server or game' },
  report: { label: 'Report a member', emoji: '🚩', desc: 'Report someone breaking the rules' },
  training: { label: 'Training / instructor request', emoji: '👨‍✈️', desc: 'Book training or ask an instructor', bi: true },
  records: { label: 'Licences, log & progress books', emoji: '🪪', desc: 'Questions about your records', bi: true },
  suggestion: { label: 'Suggestion / feedback', emoji: '💡', desc: 'Ideas to make BVGC better' },
};
// ticket staff (claim, close, add, remove, post the panel): Committee Member, CFI, or server admins
const isStaff = (m) => m.permissions.has(PermissionFlagsBits.Administrator) || hasLic(m, TICKET_ROLES);
function ticketPanel() {
  return {
    embeds: [new Embed().setColor(GREEN).setAuthor({ name: CLUB, iconURL: icon() }).setTitle('🎫 Support tickets')
      .setDescription(['Need help? Pick a ticket type below and a private channel will open with the team.', '',
        ...Object.values(TICKET_TYPES).map(t => `${t.emoji} **${t.label}** — ${t.desc}`), '', '*Please only open one ticket at a time.*'].join('\n'))
      .setImage('attachment://banner-tickets.png').setFooter({ text: 'Blue skies! ☀️', iconURL: icon() })],
    components: [row(new StringSelectMenuBuilder().setCustomId('tk_open').setPlaceholder('🎫 Open a ticket…')
      .addOptions(Object.entries(TICKET_TYPES).map(([value, t]) => ({ value, label: t.label, emoji: t.emoji, description: t.desc }))))],
    files: [file('banner-tickets.png')],
  };
}
async function ticketCategory(guild) {
  const c = cfg(guild.id);
  const cat = c.ticketCategoryId && await guild.channels.fetch(c.ticketCategoryId).catch(() => null);
  if (cat) return cat;
  const made = await guild.channels.create({ name: '🎫 Tickets', type: ChannelType.GuildCategory,
    permissionOverwrites: [{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }] });
  c.ticketCategoryId = made.id; save();
  return made;
}
async function transcript(channel) {
  const all = [];
  let before;
  for (let k = 0; k < 10; k++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    all.push(...batch.values()); before = batch.last().id;
  }
  return all.reverse().map(m => {
    const when = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 16);
    const extra = [...m.embeds.map(e => `[embed] ${e.title ?? ''} ${e.description ?? ''}`.trim()), ...m.attachments.map(a => `[file] ${a.url}`)];
    return `[${when}] ${m.member?.displayName ?? m.author.username}: ${m.content}${extra.length ? `\n    ${extra.join('\n    ')}` : ''}`;
  }).join('\n');
}
async function closeTicket(channel, by, reason = '') {
  const t = db.tickets[channel.id];
  if (!t?.open) return;
  t.open = false; t.closedAt = Date.now(); t.closedBy = by; t.reason = reason; save();
  const guild = channel.guild, type = TICKET_TYPES[t.type];
  const text = `BVGC ticket #${String(t.no).padStart(4, '0')} — ${type?.label}\nOpened by ${await nameOf(guild, t.userId)} (${t.userId})\nSubject: ${t.subject}\nClosed by ${await nameOf(guild, by)}${reason ? ` — ${reason}` : ''}\n${'='.repeat(60)}\n\n${await transcript(channel)}`;
  const summary = new Embed().setColor(GREY).setTitle(`🎫 Ticket #${String(t.no).padStart(4, '0')} closed`)
    .addFields({ name: 'Type', value: `${type?.emoji} ${type?.label}`, inline: true }, { name: 'Opened by', value: `<@${t.userId}>`, inline: true },
      { name: 'Closed by', value: `<@${by}>`, inline: true }, { name: 'Subject', value: t.subject.slice(0, 1024) },
      ...(t.claimedBy ? [{ name: 'Claimed by', value: `<@${t.claimedBy}>`, inline: true }] : []), ...(reason ? [{ name: 'Reason', value: reason }] : []))
    .setFooter({ text: CLUB, iconURL: icon() }).setTimestamp();
  const fileOf = () => new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `ticket-${String(t.no).padStart(4, '0')}.txt` });
  const c = cfg(guild.id), logId = c.modLogId ?? c.logChannelId;
  const log = logId && await guild.channels.fetch(logId).catch(() => null);
  if (log?.isTextBased()) await log.send({ embeds: [summary], files: [fileOf()] }).catch(console.error);
  const opener = await guild.members.fetch(t.userId).catch(() => null);
  opener?.send({ embeds: [EmbedBuilder.from(summary).setDescription('Your ticket has been closed. A copy of the conversation is attached.')], files: [fileOf()] }).catch(() => {});
  await channel.send({ embeds: [new Embed().setColor(GREY).setDescription('🔒 Ticket closed — this channel will be deleted in 5 seconds.')] }).catch(() => {});
  setTimeout(() => channel.delete(`Ticket closed by ${by}`).catch(() => {}), 5000);
  refreshPanels(guild).catch(() => {});
}

// ===================== COMMANDS =====================
commands.push(...[
  new SlashCommandBuilder().setName('logbook').setDescription('Get a log book (Excel) — instructors can upload the edited file to save it')
    .addUserOption(o => o.setName('student').setDescription('Whose log book (default: yours)'))
    .addAttachmentOption(o => o.setName('upload').setDescription('Instructors: the edited .xlsx file to save')),
  new SlashCommandBuilder().setName('progressbook').setDescription('Get a progress book (Excel) — instructors can upload the edited file to save it')
    .addUserOption(o => o.setName('student').setDescription('Whose progress book (default: yours)'))
    .addAttachmentOption(o => o.setName('upload').setDescription('Instructors: the edited .xlsx file to save'))
    .addBooleanOption(o => o.setName('new').setDescription('Instructors: issue a new numbered book (progress is copied over)')),
  new SlashCommandBuilder().setName('ticket').setDescription('Support tickets')
    .addSubcommand(s => s.setName('panel').setDescription('Committee / CFI: post the ticket panel')
      .addChannelOption(o => o.setName('channel').setDescription('Default: here').addChannelTypes(ChannelType.GuildText)))
    .addSubcommand(s => s.setName('add').setDescription('Committee / CFI: add someone to this ticket').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand(s => s.setName('remove').setDescription('Committee / CFI: remove someone from this ticket').addUserOption(o => o.setName('user').setDescription('Member').setRequired(true)))
    .addSubcommand(s => s.setName('close').setDescription('Close this ticket').addStringOption(o => o.setName('reason').setDescription('Reason'))),
].map(c => c.toJSON()));

// ===================== HANDLER =====================
client.on('interactionCreate', async (i) => {
  if (!i.inGuild()) return;
  const c = cfg(i.guildId), id = i.customId ?? '';
  const cmd = i.isChatInputCommand() ? i.commandName : null;
  if (!['logbook', 'progressbook', 'ticket'].includes(cmd) && !/^tk_/.test(id)) return;
  try {
    // ================= /logbook and /progressbook — get the saved file, or upload the edited one =================
    if (cmd === 'logbook' || cmd === 'progressbook') {
      const isLog = cmd === 'logbook';
      const user = i.options.getUser('student') ?? i.user;
      const upload = i.options.getAttachment('upload');
      const makeNew = !isLog && i.options.getBoolean('new');
      const self = user.id === i.user.id, bi = isBIPlus(i.member);
      const bookName = c.bookName ?? 'Progress Book';
      const what = isLog ? 'log book' : bookName.toLowerCase();
      if (user.bot) return i.reply(eph('🤖 Bots don\'t have records.'));
      if (!self && !bi) return i.reply(eph(`❌ Only instructors (BI+) can open other pilots' ${what}s. Run \`/${cmd}\` on its own to get yours.`));
      if ((upload || makeNew) && !bi) return i.reply(eph(`❌ Only instructors (BI+) can update ${what}s. Ask an instructor after your flight!`));
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      const tag = `/${cmd} student:@${user.username} upload:`;

      // ---- new progress book ----
      if (makeNew) {
        const { book, prev } = await issueBook(i.guild, user.id, i.user.id);
        const buf = await progressBuffer(i.guild, book);
        const file = xlsx(buf, `BVGC-${safe(bookName)}-${book.no}-${safe(user.username)}.xlsx`);
        dm(member, GREEN, `📘 New ${bookName} ${book.no}`, `${i.user} has issued you a new ${what}.${prev ? ` It replaces ${prev.no} — your progress has been copied over.` : ''}\nRun \`/progressbook\` any time to see it.`);
        await logTo(i.guild, new Embed().setColor(GREEN).setTitle(`📘 ${bookName} ${book.no} issued`).setDescription(`${user} — by ${i.user}${prev ? ` · replaces ${prev.no}` : ''}`).setTimestamp());
        await refreshPanels(i.guild);
        return i.editReply({ content: `📘 Issued **${book.no}** to ${user}${prev ? ` (replaces ${prev.no}, progress copied)` : ''}. Here it is — edit it, then upload with \`${tag}\``,
          embeds: [progressSummary(user, book, c)], files: [file] });
      }

      // ---- upload an edited file ----
      if (upload) {
        if (!/\.xlsx$/i.test(upload.name)) return i.editReply('❌ Please upload the **.xlsx** Excel file (not a PDF or a screenshot).');
        if (upload.size > 15 * 1024 * 1024) return i.editReply('❌ That file is too big (15 MB max).');
        const res = await fetch(upload.url);
        if (!res.ok) return i.editReply('❌ I couldn\'t download that file from Discord — try again.');
        const buf = Buffer.from(await res.arrayBuffer());
        try {
          if (isLog) {
            const before = logs(i.guildId, user.id).length;
            const { entries } = await parseLogBook(buf);
            db.logbook[i.guildId][user.id] = entries;
            addVersion(logRec(i.guildId, user.id).versions, { file: storeFile(i.guildId, user.id, `logbook-${stamp()}.xlsx`, buf), at: Date.now(), by: i.user.id });
            save();
            const diff = entries.length - before, t = logTotals(entries);
            const change = diff > 0 ? `+${diff} flight${diff === 1 ? '' : 's'}` : diff < 0 ? `${diff} flight${diff === -1 ? '' : 's'}` : 'no change in the number of flights';
            if (!self) dm(member, GREEN, '📗 Your log book was updated', `${i.user} updated your log book: **${change}**.\nYou now have **${t.flights}** flights and **${hm(t.all)}** total. Run \`/logbook\` to get your copy.`);
            await logTo(i.guild, new Embed().setColor(GREEN).setTitle('📗 Log book updated').setDescription(`${user} — by ${i.user} · ${change}`).setTimestamp());
            return i.editReply({ content: `💾 Saved ${user}'s log book — **${change}**.`, embeds: [logSummary(user, user.id, i.guildId)] });
          }
          let book = activeBook(i.guildId, user.id);
          const parsed = await parseProgressBook(buf);
          if (book && parsed.bookNo && parsed.bookNo !== book.no)
            return i.editReply(`❌ That file is **${parsed.bookNo}**, but ${user}'s current ${what} is **${book.no}**. Wrong student or an old copy? Download the current one with \`/progressbook student:@${user.username}\`.`);
          let issued = null;
          if (!book) { ({ book } = await issueBook(i.guild, user.id, i.user.id)); issued = book.no; }
          const before = doneCount(book), wasReady = soloReady(book);
          book.progress = parsed.progress; book.theory = parsed.theory;
          book.versions ??= [];
          addVersion(book.versions, { file: storeFile(i.guildId, user.id, `progressbook-${book.no}-${stamp()}.xlsx`, buf), at: Date.now(), by: i.user.id });
          save();
          const diff = doneCount(book) - before, nowReady = soloReady(book);
          const change = diff > 0 ? `+${diff} item${diff === 1 ? '' : 's'} satisfactory` : diff < 0 ? `${diff} item${diff === -1 ? '' : 's'} satisfactory` : 'saved';
          if (!self) dm(member, BRIGHT, `📘 Your ${what} was updated`, `${i.user} updated your ${what} **${book.no}**: **${change}**.${nowReady && !wasReady ? '\n\n🪂 **You\'re solo ready!** All pre-solo exercises are satisfactory.' : ''}\nRun \`/progressbook\` to get your copy.`);
          await logTo(i.guild, new Embed().setColor(GREEN).setTitle(`📘 ${bookName} ${book.no} updated`).setDescription(`${user} — by ${i.user} · ${change}${nowReady && !wasReady ? '\n🪂 **Now solo ready!**' : ''}`).setTimestamp());
          await refreshPanels(i.guild);
          return i.editReply({ content: `💾 Saved ${user}'s **${book.no}** — **${change}**.${issued ? ` (They had no book, so I issued **${issued}**.)` : ''}${nowReady && !wasReady ? '\n🪂 **They\'re now solo ready!**' : ''}`,
            embeds: [progressSummary(user, book, c)] });
        } catch (err) {
          return i.editReply(`❌ I couldn't read that file: ${err.message}`);
        }
      }

      // ---- download the saved file ----
      const how = bi ? `\n✏️ **To update:** open it in Excel, Google Sheets or LibreOffice, make your changes, save it as **.xlsx**, then run \`${tag}\` and attach it.`
        : '\n*This is your copy — only instructors can update the club\'s copy.*';
      if (isLog) {
        const buf = await logbookBuffer(i.guild, user.id);
        return i.editReply({ content: `📗 ${self ? 'Your' : `${user}'s`} log book.${how}`, embeds: [logSummary(user, user.id, i.guildId)],
          files: [xlsx(buf, `BVGC-Log-Book-${safe(user.username)}.xlsx`)] });
      }
      let book = activeBook(i.guildId, user.id), issued = null;
      if (!book) {
        if (!bi) return i.editReply({ embeds: [progressSummary(user, null, c).setDescription(`You don't have a ${what} yet — an instructor will set one up when you start training.`)] });
        ({ book } = await issueBook(i.guild, user.id, i.user.id)); issued = book.no;
      }
      const buf = await progressBuffer(i.guild, book);
      const components = book.link ? [row(new ButtonBuilder().setLabel('Online copy').setEmoji('🔗').setStyle(ButtonStyle.Link).setURL(book.link))] : [];
      return i.editReply({ content: `📘 ${self ? 'Your' : `${user}'s`} ${what} **${book.no}**.${issued ? ` *(New — I've just issued it.)*` : ''}${how}`,
        embeds: [progressSummary(user, book, c)], components, files: [xlsx(buf, `BVGC-${safe(bookName)}-${book.no}-${safe(user.username)}.xlsx`)] });
    }

    // ================= /ticket =================
    if (cmd === 'ticket') {
      const sub = i.options.getSubcommand();
      if (sub === 'panel') {
        if (!isStaff(i.member)) return i.reply(eph('❌ Only the **Committee** or the **CFI** can post the ticket panel.'));
        const ch = i.options.getChannel('channel') ?? i.channel;
        await ch.send(ticketPanel());
        const found = ticketStaffRoles(i.guild);
        return i.reply(eph(`🎫 Ticket panel posted in ${ch}.${found.length < TICKET_ROLES.length ? `\n⚠️ I couldn't find a role called ${TICKET_ROLES.filter(n => !findLicenceRole(i.guild, n)).map(n => `**${n}**`).join(' or ')} — check the role name.` : ''}`));
      }
      const t = db.tickets[i.channelId];
      if (!t?.open) return i.reply(eph('❌ Use this inside an open ticket channel.'));
      const staff = isStaff(i.member);
      if (sub === 'close') {
        if (!staff && i.user.id !== t.userId) return i.reply(eph('❌ Only the **Committee**, the **CFI** or the person who opened it can close this ticket.'));
        await i.reply('🔒 Closing ticket…');
        return closeTicket(i.channel, i.user.id, i.options.getString('reason') ?? '');
      }
      if (!staff) return i.reply(eph('❌ Only the **Committee** or the **CFI** can do that.'));
      const user = i.options.getUser('user');
      if (sub === 'add') {
        await i.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
        return i.reply(`➕ Added ${user} to this ticket.`);
      }
      if (sub === 'remove') {
        if (user.id === t.userId) return i.reply(eph('❌ You can\'t remove the person who opened the ticket.'));
        await i.channel.permissionOverwrites.delete(user.id);
        return i.reply(`➖ Removed ${user} from this ticket.`);
      }
    }

    // ---------- ticket components ----------
    if (i.isStringSelectMenu() && id === 'tk_open') {
      const type = i.values[0];
      const open = Object.entries(db.tickets).find(([, t]) => t.guildId === i.guildId && t.userId === i.user.id && t.open);
      if (open) return i.reply(eph(`🎫 You already have an open ticket: <#${open[0]}>`));
      return i.showModal(new ModalBuilder().setCustomId(`tk_modal:${type}`).setTitle(`${TICKET_TYPES[type].emoji} ${TICKET_TYPES[type].label}`.slice(0, 45)).addComponents(
        row(new TextInputBuilder().setCustomId('subject').setLabel('Subject').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100)),
        row(new TextInputBuilder().setCustomId('details').setLabel('Tell us more').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1500)
          .setPlaceholder(type === 'report' ? 'Who, what happened, when — screenshots can be added in the ticket' : 'Give as much detail as you can')),
      ));
    }
    if (i.isModalSubmit() && id.startsWith('tk_modal:')) {
      const type = id.split(':')[1], tt = TICKET_TYPES[type];
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const cat = await ticketCategory(i.guild);
      c.ticketNext ??= 1;
      const no = c.ticketNext++;
      const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks];
      const overwrites = [
        { id: i.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: i.guild.members.me.id, allow: [...allow, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] },
        { id: i.user.id, allow },
        ...ticketStaffRoles(i.guild).map(r => ({ id: r.id, allow: [...allow, PermissionFlagsBits.ManageMessages] })),
        ...(tt.bi ? ['BI', 'FI(S)', 'FE(S)', 'FI(C)', 'CFI'].map(l => findLicenceRole(i.guild, l)).filter(Boolean).map(r => ({ id: r.id, allow })) : []),
      ];
      const ch = await i.guild.channels.create({ name: `ticket-${String(no).padStart(4, '0')}-${safe(i.user.username)}`.toLowerCase(), type: ChannelType.GuildText,
        parent: cat.id, topic: `${tt.label} · opened by ${i.user.tag}`, permissionOverwrites: overwrites });
      const subject = i.fields.getTextInputValue('subject');
      db.tickets[ch.id] = { guildId: i.guildId, no, type, userId: i.user.id, subject, open: true, openedAt: Date.now() }; save();
      const staffRoles = ticketStaffRoles(i.guild), staffPing = staffRoles.map(r => `${r}`).join(' ');
      await ch.send({
        content: `${i.user}${staffPing ? ` · ${staffPing}` : ''}`,
        embeds: [new Embed().setColor(GREEN).setAuthor({ name: `${i.member.displayName} (@${i.user.username})`, iconURL: i.user.displayAvatarURL() })
          .setTitle(`${tt.emoji} Ticket #${String(no).padStart(4, '0')} — ${tt.label}`)
          .addFields({ name: 'Subject', value: subject }, { name: 'Details', value: i.fields.getTextInputValue('details').slice(0, 1024) })
          .setFooter({ text: 'A member of the team will be with you soon. Press 🔒 Close when you\'re done.', iconURL: icon() }).setTimestamp()],
        components: [row(btn('tk_claim', 'Claim', '🙋', ButtonStyle.Primary), btn('tk_close', 'Close', '🔒', ButtonStyle.Danger))],
        allowedMentions: { users: [i.user.id], roles: staffRoles.map(r => r.id) },
      });
      refreshPanels(i.guild).catch(() => {});
      return i.editReply(`🎫 Your ticket is open: ${ch}`);
    }
    if (i.isButton() && id.startsWith('tk_')) {
      const t = db.tickets[i.channelId];
      if (!t?.open) return i.reply(eph('This ticket is already closed.'));
      const staff = isStaff(i.member);
      if (id === 'tk_claim') {
        if (!staff) return i.reply(eph('❌ Only the **Committee** or the **CFI** can claim tickets.'));
        t.claimedBy = i.user.id; save();
        const e = EmbedBuilder.from(i.message.embeds[0]);
        e.setFields(...(i.message.embeds[0].fields ?? []).filter(f => f.name !== '🙋 Claimed by'), { name: '🙋 Claimed by', value: `${i.user}` });
        await i.update({ embeds: [e], components: [row(btn('tk_claim', 'Claimed', '🙋', ButtonStyle.Primary).setDisabled(true), btn('tk_close', 'Close', '🔒', ButtonStyle.Danger))] });
        return i.followUp(`🙋 ${i.user} will look after this ticket.`);
      }
      if (id === 'tk_close') {
        if (!staff && i.user.id !== t.userId) return i.reply(eph('❌ Only the **Committee**, the **CFI** or the person who opened it can close this ticket.'));
        return i.reply({ content: '🔒 Close this ticket? A transcript will be saved.', components: [row(btn('tk_confirm', 'Close ticket', '🔒', ButtonStyle.Danger), btn('tk_cancel', 'Cancel', '↩️'))] });
      }
      if (id === 'tk_cancel') return i.update({ content: '↩️ Cancelled.', components: [] });
      if (id === 'tk_confirm') {
        if (!staff && i.user.id !== t.userId) return i.reply(eph('❌ Only the **Committee**, the **CFI** or the person who opened it can close this ticket.'));
        await i.update({ content: `🔒 Closing — requested by ${i.user}…`, components: [] });
        return closeTicket(i.channel, i.user.id);
      }
    }
  } catch (err) {
    console.error(err);
    const msg = eph(`⚠️ Something went wrong: ${err.message}`);
    if (i.isRepliable()) (i.replied || i.deferred ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

// =====================================================================
// ================= GUIDE CHANNELS (/guide setup) ======================
// =====================================================================
// 📘 pilot-guide      – everyone can read, nobody can post
// 👨‍✈️ instructor-guide – only BI+ / CFI can see it; the Instructor Guide PDF is posted there
const guideEmbed = (title, lines) => new Embed().setColor(GREEN).setTitle(title).setDescription(lines.join('\n'));
function pilotGuide() {
  return [
    { embeds: [guideEmbed('📘 Pilot Guide — how your training works', [
      'Welcome to the **British Virtual Gliding Club**! 🪂',
      'Our club bot keeps your **training records** — your **log book** and your **progress book** — so you always know where you are.',
      'Instructors fill them in after you fly. You can look at them any time. Here\'s everything you need to know.',
    ]).setImage('attachment://banner-pilotguide.png')], files: [file('banner-pilotguide.png')] },
    { embeds: [guideEmbed('🧭 Your training journey', [
      '**1. Get a progress book** 📘 — an instructor issues one when you start training.',
      '**2. Fly with instructors** — every flight goes in your **log book**, and the exercises you fly are signed in your **progress book**.',
      '**3. Become solo ready** — when exercises **1-5, 6-8, 9-10, 12** and one launch method (**11a winch** or **11b aerotow**) are all ✅.',
      '**4. First solo!** 🎉 — you go **on daily checks**: each flying day an instructor flies with you first, then clears you for solo until **midnight**.',
      '**5. Off checks** 🎓 — after about **13 good solos**, an instructor signs you off checks.',
      '**6. Stay current** — a check flight every **28 days**, or every **year** if you hold an **SPL**. The bot reminds you.',
    ])] },
    { embeds: [guideEmbed('🔵🟡✅ What the stages mean', [
      'Every exercise in your progress book has three stages:',
      '🔵 **Briefed** — you\'ve been told what you\'ll do and why.',
      '🟡 **Taught** — your instructor has shown you and you\'ve practised it together.',
      '✅ **Satisfactory** — you can fly it well, on your own, every time.',
      '',
      'It\'s normal for things to sit at 🟡 for a while. Keep flying! 💪',
    ])] },
    { embeds: [guideEmbed('📗 Seeing your records', [
      '`/progressbook` — your progress book as an Excel file, plus progress bars and whether you\'re **solo ready**',
      '`/logbook` — your log book as an Excel file, plus your flights, hours and launches',
      '**📊 My Status** — on the check flight panel',
      '`/canfly` — can you fly solo today?',
      '',
      '*Only instructors can add to your records. Spotted a mistake? Open a ticket.*',
    ])] },
    { embeds: [guideEmbed('🟢 Can I fly solo today?', [
      'Type `/canfly` to find out:',
      '🟢 **CAN FLY** — you\'re current, go and enjoy it',
      '🟡 **SIGN-OFF PENDING** — your check flight is done, waiting for the timer',
      '🔴 **CANNOT FLY** — fly with an instructor first. It tells you why.',
      '',
      'If you have the **Needs Check Flight** role, you need a check flight before flying solo.',
    ])] },
    { embeds: [guideEmbed('🎫 Need help?', [
      'Open a ticket from the ticket panel — pick **👨‍✈️ Training** to book training, or **🪪 Licences, log & progress books** for questions about your records.',
      '',
      'Blue skies! ☀️',
    ]).setFooter({ text: CLUB, iconURL: icon() })] },
    { content: '📖 **BVGC Training Manual** — one page per lesson, with diagrams. Read the lesson before you fly it!',
      files: [new AttachmentBuilder(asset('BVGC-Training-Manual.pdf'), { name: 'BVGC-Training-Manual.pdf' })] },
  ];
}
function instructorGuide() {
  return [
    { embeds: [guideEmbed('👨‍✈️ Instructor Guide — training records made easy', [
      'This channel is for **BI(S), FI(S), FE(S), FI(C)** and the **CFI**.',
      '**BI+** (BI, FI(S), FE(S), FI(C), CFI) can update log books and progress books, and use the check flight panel.',
      '',
      '📄 The **BVGC Instructor Guide** and 📖 **Training Manual** (lesson briefings with diagrams) are at the bottom of this channel.',
    ]).setImage('attachment://banner-instructorguide.png')], files: [file('banner-instructorguide.png')] },
    { embeds: [guideEmbed('✈️ After every flight — get it, edit it, upload it', [
      '**1. Get it** → `/logbook student:@pilot` — the bot sends their saved log book (Excel).',
      '**2. Edit it** → open it in Excel, Google Sheets or LibreOffice and add the flight. Save as **.xlsx**.',
      '**3. Upload it** → `/logbook student:@pilot upload:` and attach the file. Done — the student gets a DM.',
      '',
      'Same for the progress book: `/progressbook student:@pilot` → fill in **Briefed / Taught / Satisfactory** with your name and the date → upload.',
      '`/progressbook student:@pilot new:True` issues a new numbered book (progress is copied over).',
      '',
      '*Every version is kept, so nothing is ever lost. Always download the latest copy before editing.*',
    ])] },
    { embeds: [guideEmbed('🎓 BI(S) or FI(S)?', [
      'The card follows the BGA training card. Items marked **BI(S)** — safety brief, familiarisation, canopy & emergency egress, lookout, handover, primary effects of controls, airbrakes, flaps, undercarriage — can be signed by a **BI(S)**.',
      'Everything else needs an **FI(S)** or above. The **Level** column in the Excel file shows which is which — only sign what you\'re rated for.',
    ])] },
    { embeds: [guideEmbed('🪂 Solo and daily checks', [
      '`/progressbook student:@pilot` shows **✅ solo ready** when the pre-solo exercises are done.',
      'On the **check flight panel**:',
      '> 🟢 **Clear for Solo** — after today\'s check flight. Ends at **midnight**.',
      '> 📅 **Put on Checks** — after first solo.',
      '> 🎓 **Sign Off Checks** — normally after about 13 good solos.',
      '> ⚠️ **Require** — make anyone fly a check flight first.',
      '> 🔍 **Review** — everything about a pilot in one place.',
      '',
      '🕛 At midnight, everyone on checks needs a check flight again. Pilots off checks are due every **28 days**, SPL holders every **year** — automatically.',
    ])] },
    { embeds: [guideEmbed('📘 Books, licences & tickets', [
      '`/licence issue` — SPL, TMG, IFP, BI, FI(S), FE(S), FI(C)',
      '`/canfly` — check anyone before a solo launch',
      '',
      '🎫 **Training** and **Records** tickets are visible to instructors so you can help — the **Committee** or **CFI** claim and close them.',
    ]).setFooter({ text: CLUB, iconURL: icon() })] },
    { content: '📄 **BVGC Instructor Guide** — how we train and keep records, plus a printable training card and pre-solo declaration.\n📖 **BVGC Training Manual** — a one-page briefing for every lesson, with diagrams. Brief from it; students have it too.',
      files: [new AttachmentBuilder(asset('BVGC-Instructor-Guide.pdf'), { name: 'BVGC-Instructor-Guide.pdf' }),
        new AttachmentBuilder(asset('BVGC-Training-Manual.pdf'), { name: 'BVGC-Training-Manual.pdf' })] },
  ];
}

async function postGuide(guild, kind, parentId) {
  const c = cfg(guild.id);
  c.guides ??= {};
  const saved = c.guides[kind] ?? {};
  let ch = saved.channelId && await guild.channels.fetch(saved.channelId).catch(() => null);
  const me = guild.members.me.id, everyone = guild.roles.everyone.id;
  const read = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  const botPerms = [...read, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ManageMessages];
  const instructorRoles = [...['BI', 'FI(S)', 'FE(S)', 'FI(C)', 'CFI'].map(l => findLicenceRole(guild, l)?.id), c.instructorRoleId].filter(Boolean);
  const overwrites = kind === 'pilot'
    ? [{ id: everyone, allow: read, deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions, PermissionFlagsBits.CreatePublicThreads] }, { id: me, allow: botPerms }]
    : [{ id: everyone, deny: [PermissionFlagsBits.ViewChannel] }, { id: me, allow: botPerms },
      ...[...new Set(instructorRoles)].map(id => ({ id, allow: [...read, PermissionFlagsBits.SendMessages] }))];
  if (!ch) {
    ch = await guild.channels.create({ name: kind === 'pilot' ? '📘│pilot-guide' : '👨‍✈️│instructor-guide', type: ChannelType.GuildText,
      parent: parentId ?? undefined, permissionOverwrites: overwrites,
      topic: kind === 'pilot' ? 'How your training records, log book and progress book work' : 'For BI(S), FI(S), FE(S), FI(C) and the CFI — how to use the training records' });
  } else {
    await ch.permissionOverwrites.set(overwrites).catch(() => {}); // re-apply (e.g. new instructor roles)
    for (const mid of saved.messageIds ?? []) await ch.messages.delete(mid).catch(() => {});
  }
  const ids = [];
  for (const msg of kind === 'pilot' ? pilotGuide() : instructorGuide()) ids.push((await ch.send(msg)).id);
  c.guides[kind] = { channelId: ch.id, messageIds: ids }; save();
  return ch;
}

commands.push(new SlashCommandBuilder().setName('guide').setDescription('Guide channels for pilots and instructors')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s => s.setName('setup').setDescription('Create (or refresh) the pilot guide and instructor guide channels')).toJSON());

client.on('interactionCreate', async (i) => {
  if (!i.inGuild() || !i.isChatInputCommand() || i.commandName !== 'guide') return;
  try {
    if (!i.member.permissions.has(PermissionFlagsBits.ManageGuild)) return i.reply(eph('❌ You need **Manage Server**.'));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const parent = i.channel.parentId;
    const pilot = await postGuide(i.guild, 'pilot', parent);
    const instr = await postGuide(i.guild, 'instructor', parent);
    return i.editReply(`📚 Done!\n📘 ${pilot} — everyone can read it, nobody can post.\n👨‍✈️ ${instr} — only BI(S), FI(S), FE(S), FI(C) and CFI can see it, with the Instructor Guide PDF.\nRun \`/guide setup\` again any time to refresh them.`);
  } catch (err) {
    console.error(err);
    const msg = eph(`⚠️ Something went wrong: ${err.message}`);
    (i.replied || i.deferred ? i.editReply(msg) : i.reply(msg)).catch(() => {});
  }
});

// =====================================================================
// ================= BACKUPS TO DISCORD (/backup + weekly) =============
// =====================================================================
// Zips data.json + the latest version of every log book and progress book, and posts it to Discord —
// so your records are safe even if the server is lost. Split into parts to stay under Discord's upload limit.
const AdmZip = require('adm-zip');
const PART_LIMIT = 9 * 1024 * 1024; // Discord's free upload limit is 10 MB
function latestRecordFiles() {
  const files = [];
  for (const users of Object.values(db.recordFiles ?? {})) for (const r of Object.values(users)) if (r.logbook?.versions?.length) files.push(r.logbook.versions.at(-1).file);
  for (const list of Object.values(db.books ?? {})) for (const b of list) if (b.versions?.length) files.push(b.versions.at(-1).file);
  return [...new Set(files)].filter(f => fs.existsSync(path.join(DATA_DIR, f)));
}
function backupZips() {
  save();
  const date = new Date().toISOString().slice(0, 10);
  const parts = [];
  let zip = new AdmZip(), size = 0;
  zip.addLocalFile(DATA_FILE); size += fs.statSync(DATA_FILE).size;
  for (const rel of latestRecordFiles()) {
    const full = path.join(DATA_DIR, rel), sz = fs.statSync(full).size;
    if (size + sz > PART_LIMIT && size > 0) { parts.push(zip); zip = new AdmZip(); size = 0; }
    zip.addLocalFile(full, path.dirname(rel)); size += sz;
  }
  parts.push(zip);
  return parts.map((z, k) => new AttachmentBuilder(z.toBuffer(), { name: `bvgc-backup-${date}${parts.length > 1 ? `-part${k + 1}of${parts.length}` : ''}.zip` }));
}
async function postBackup(channel, by) {
  const files = backupZips();
  const recs = latestRecordFiles().length;
  for (let k = 0; k < files.length; k++) {
    await channel.send({
      embeds: k ? [] : [new Embed().setTitle('💾 Backup').setDescription([
        `**data.json** + the latest copy of **${recs}** log book / progress book file${recs === 1 ? '' : 's'}${files.length > 1 ? ` · ${files.length} parts` : ''}.`,
        'To restore: unzip into the bot\'s data folder (DATA_DIR) and restart the bot.',
        by ? `Requested by <@${by}>` : '*Weekly automatic backup*'].join('\n')).setTimestamp()],
      files: [files[k]],
    });
  }
  return files.length;
}
async function weeklyBackups() {
  if (Date.now() - (db.lastDiscordBackup ?? 0) < 7 * DAY - 3600e3) return;
  db.lastDiscordBackup = Date.now(); save();
  for (const g of client.guilds.cache.values()) {
    const id = cfg(g.id).settingsChannelId;
    const ch = id && await g.channels.fetch(id).catch(() => null);
    if (ch?.isTextBased()) await postBackup(ch).catch(e => console.error('Weekly backup:', e.message));
  }
}
commands.push(new SlashCommandBuilder().setName('backup').setDescription('Download a backup of all bot data and records')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON());
client.on('interactionCreate', async (i) => {
  if (!i.inGuild() || !i.isChatInputCommand() || i.commandName !== 'backup') return;
  try {
    if (!i.member.permissions.has(PermissionFlagsBits.ManageGuild)) return i.reply(eph('❌ You need **Manage Server**.'));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const files = backupZips();
    await i.editReply({ content: `💾 Here's a backup of everything (${latestRecordFiles().length} record files). Keep it somewhere safe.`
      + `${files.length > 1 ? `\nIt's split into **${files.length} parts** to fit Discord's limit.` : ''}`, files: files.slice(0, 10) });
  } catch (e) {
    console.error(e);
    (i.deferred ? i.editReply(`⚠️ Backup failed: ${e.message}`) : i.reply(eph(`⚠️ Backup failed: ${e.message}`))).catch(() => {});
  }
});

// =====================================================================
// ================= FREE HOSTING RENEWAL REMINDER =====================
// =====================================================================
// Free bot hosts make you press "renew" every few days. Put RENEW_EVERY_DAYS=4 (and RENEW_URL=…) in .env
// and the bot reminds you in #checkflight-settings before it's due. Press ✅ when you've renewed.
const RENEW_DAYS = Number(process.env.RENEW_EVERY_DAYS) || 0;
const RENEW_URL = process.env.RENEW_URL || '';
function renewPanel(dueAt) {
  const overdue = dueAt <= Date.now();
  const buttons = [btn('renew_done', 'I\'ve renewed it', '✅', ButtonStyle.Success)];
  if (/^https?:\/\//.test(RENEW_URL)) buttons.unshift(new ButtonBuilder().setLabel('Open hosting panel').setEmoji('🔗').setStyle(ButtonStyle.Link).setURL(RENEW_URL));
  return {
    embeds: [new Embed().setColor(overdue ? RED : AMBER).setTitle(overdue ? '⏰ Renew the bot\'s hosting NOW' : '⏰ Renew the bot\'s hosting')
      .setDescription([`The free hosting needs renewing every **${RENEW_DAYS} days**. ${overdue ? '**It\'s due now** — if it isn\'t renewed the bot will go offline.' : `It's due ${ts(dueAt)}.`}`,
        '', '1. Open the hosting panel and press **Renew**.', '2. Press **✅ I\'ve renewed it** here.'].join('\n')).setTimestamp()],
    components: [row(...buttons)],
  };
}
async function renewCheck() {
  if (!RENEW_DAYS) return;
  db.renewedAt ??= Date.now();
  const dueAt = db.renewedAt + RENEW_DAYS * DAY;
  if (Date.now() < dueAt - DAY) return;                                  // remind from 1 day before it's due
  if (Date.now() - (db.lastRenewReminder ?? 0) < 12 * 3600e3) return;    // at most twice a day
  db.lastRenewReminder = Date.now(); save();
  for (const g of client.guilds.cache.values()) {
    const id = cfg(g.id).settingsChannelId;
    const ch = id && await g.channels.fetch(id).catch(() => null);
    if (ch?.isTextBased()) await ch.send(renewPanel(dueAt)).catch(() => {});
  }
}
client.on('interactionCreate', async (i) => {
  if (!i.inGuild() || !i.isButton() || i.customId !== 'renew_done') return;
  if (!i.member.permissions.has(PermissionFlagsBits.ManageGuild)) return i.reply(eph('❌ You need **Manage Server**.')).catch(() => {});
  db.renewedAt = Date.now(); db.lastRenewReminder = 0; save();
  return i.update({ embeds: [new Embed().setColor(BRIGHT).setTitle('✅ Hosting renewed').setDescription(`Renewed by ${i.user} — next due ${ts(Date.now() + RENEW_DAYS * DAY)}.`).setTimestamp()], components: [] }).catch(() => {});
});

// =====================================================================
// ================= /help + keeping the bot alive ======================
// =====================================================================
const STARTED = Date.now();
commands.push(new SlashCommandBuilder().setName('help').setDescription('What can this bot do?').toJSON());
client.on('interactionCreate', async (i) => {
  if (!i.inGuild() || !i.isChatInputCommand() || i.commandName !== 'help') return;
  const m = i.member, bi = isBIPlus(m), staff = isStaff(m), admin = m.permissions.has(PermissionFlagsBits.ManageGuild);
  const e = new Embed().setTitle('🪂 BVGC Bot — help').setThumbnail(icon())
    .setDescription('Here\'s everything you can use. Commands you can\'t use are hidden from you in Discord.')
    .addFields(
      { name: '🧑‍✈️ Everyone', value: ['`/canfly` — can you (or anyone) fly solo today?', '`/progressbook` — your progress book (Excel) + progress bars',
        '`/logbook` — your log book (Excel) + totals', '**📊 My Status** on the check flight panel', '🎫 Open a ticket from the ticket panel'].join('\n') },
      ...(bi ? [{ name: '👨‍✈️ Instructors (BI+)', value: ['`/logbook student:@pilot` → edit → `upload:` the file', '`/progressbook student:@pilot` → edit → `upload:` the file',
        '`/progressbook student:@pilot new:True` — new numbered book', 'Check flight panel: Submit · Review · Require · Clear for Solo · Checks',
        '`/licence issue · revoke · view`'].join('\n') }] : []),
      ...(staff ? [{ name: '🎫 Committee & CFI', value: '`/ticket panel` · 🙋 Claim · 🔒 Close · `/ticket add` · `/ticket remove`' }] : []),
      ...(admin ? [{ name: '🛡️ Staff & admins', value: ['`/server startup` · `/announce` · `/rules`', '`/checkflight` · `/guide setup` · `/backup`',
        '`/mod` warn · timeout · kick · ban · purge · slowmode · lock', 'Settings: the **#checkflight-settings** channel'].join('\n') }] : []),
    )
    .setFooter({ text: `${CLUB} · online for ${human(Date.now() - STARTED)} · ping ${Math.round(client.ws.ping)}ms`, iconURL: icon() });
  return i.reply({ embeds: [e], flags: MessageFlags.Ephemeral }).catch(() => {});
});

// never let one bad interaction take the whole bot down; log it and carry on
client.on('error', (e) => console.error('Discord client error:', e.message));
process.on('unhandledRejection', (e) => console.error('Unhandled promise rejection:', e));
process.on('uncaughtException', (e) => { console.error('Crash:', e); try { save(); } catch {} process.exit(1); }); // pm2 / Docker restarts it
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { console.log('Shutting down — saving data…'); try { save(); } catch {} client.destroy(); process.exit(0); });

client.login(TOKEN);
