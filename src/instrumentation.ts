export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Fix the server start time now, not on the first health check
  (await import("./lib/boot")).bootTime();

  // Node gives each address of a name 250 ms to connect and then calls it a failure: too little when the line is busy,
  // and where there is no IPv6 the next address fails at once ("fetch failed (ETIMEDOUT)")
  (await import("net")).setDefaultAutoSelectFamilyAttemptTimeout(2500);

  // Which address each request really comes from (screens on the internal network)
  (await import("./lib/internal-network")).markPeers();

  // What a Shelly Wall Display asks before it opens an address
  (await import("./lib/home-assistant")).answerDisplays();

  // Docker sends SIGTERM when the container is replaced. Tell open pages first (they show the update screen), then exit.
  // NEXT_MANUAL_SIG_HANDLE=true (Dockerfile) stops Next.js from exiting on SIGTERM itself before this runs.
  {
    const { announceShutdown } = await import("./lib/live");
    const shutdown = (signal: string) => {
      console.log(`[server] ${signal}: announcing the restart to open pages, then exiting`);
      announceShutdown();
      // Reolink devices have only a few sessions each: give ours back rather than leave them until their lease ends
      import("./lib/integrations/reolink").then(m => m.reolinkLogoutAll()).catch(() => {});
      // HomePods playing are let go, and their Spotify receivers end
      import("./lib/integrations/homepod").then(m => m.closeHomePods()).catch(() => {});
      // Matter devices: what they said last is kept
      import("./lib/integrations/matter").then(m => m.closeMatter()).catch(() => {});
      setTimeout(() => process.exit(0), 500);
    };
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
  }

  // Create tables if they don't exist
  try {
    const { db, isDbUnreachable } = await import("./lib/db");

    // After a Docker (host) restart every container starts at once and the database often is not answering yet.
    // A failed query here used to break the app for good (Next.js never runs this hook again; every request answered
    // 500 and the container stayed unhealthy), so wait for the database first, however long it takes. Only "not
    // answering" is waited for; any other error (wrong password, missing database) ends the process below.
    {
      const where = `${process.env.TIBERIUS_DB_HOST}:${process.env.TIBERIUS_DB_PORT ?? 3306}`;
      for (let attempt = 1; ; attempt++) {
        try {
          await db.execute("SELECT 1" as unknown as Parameters<typeof db.execute>[0]);
          if (attempt > 1) console.log(`[db] Connected to ${where}`);
          break;
        } catch (err) {
          if (!isDbUnreachable(err)) throw err;
          if (attempt === 1 || attempt % 12 === 0) console.warn(`[db] Waiting for the database at ${where} (not answering yet)…`);
          await new Promise(resolve => setTimeout(resolve, Math.min(attempt, 5) * 1000));
        }
      }
    }
    const stmts = [
      `CREATE TABLE IF NOT EXISTS \`webapp_settings\` (
        \`key\` varchar(255) NOT NULL,
        \`value\` text NOT NULL,
        \`updated_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_permission_groups\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(255) NOT NULL,
        \`description\` varchar(500),
        \`permissions\` text NOT NULL DEFAULT ('[]'),
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_users\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`email\` varchar(255) NOT NULL,
        \`username\` varchar(255) NULL,
        \`display_name\` varchar(255),
        \`source\` varchar(50) NOT NULL DEFAULT 'local',
        \`azure_oid\` varchar(255),
        \`password_hash\` varchar(255),
        \`disabled\` boolean NOT NULL DEFAULT false,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`webapp_users_email_unique\` (\`email\`),
        UNIQUE KEY \`webapp_users_username_unique\` (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_user_groups\` (
        \`user_id\` int NOT NULL,
        \`group_id\` int NOT NULL,
        PRIMARY KEY (\`user_id\`, \`group_id\`),
        CONSTRAINT \`webapp_user_groups_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`webapp_user_groups_group_fk\` FOREIGN KEY (\`group_id\`) REFERENCES \`webapp_permission_groups\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_entra_groups\` (
        \`group_id\` int NOT NULL,
        \`oid\` varchar(64) NOT NULL,
        PRIMARY KEY (\`group_id\`),
        UNIQUE KEY \`webapp_entra_groups_oid\` (\`oid\`),
        CONSTRAINT \`webapp_entra_groups_group_fk\` FOREIGN KEY (\`group_id\`) REFERENCES \`webapp_permission_groups\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_user_themes\` (
        \`user_id\` int NOT NULL,
        \`theme\` varchar(10) NULL,
        \`design\` varchar(20) NULL,
        \`glass\` text NULL,
        PRIMARY KEY (\`user_id\`),
        CONSTRAINT \`webapp_user_themes_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_notification_prefs\` (
        \`user_id\` int NOT NULL,
        \`prefs\` text NOT NULL,
        PRIMARY KEY (\`user_id\`),
        CONSTRAINT \`webapp_notification_prefs_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_sessions\` (
        \`id\` varchar(255) NOT NULL,
        \`user_id\` int NOT NULL,
        \`expires_at\` timestamp NOT NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`webapp_sessions_user_id_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_push_subscriptions\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`user_id\` int NOT NULL,
        \`endpoint\` text NOT NULL,
        \`p256dh\` text NOT NULL,
        \`auth\` varchar(255) NOT NULL,
        \`label\` varchar(255),
        \`enabled\` boolean NOT NULL DEFAULT true,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`webapp_push_sub_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_audit_logs\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`user_email\` varchar(255),
        \`action\` varchar(100) NOT NULL,
        \`resource\` varchar(255) NOT NULL,
        \`detail\` text,
        \`ip\` varchar(45),
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`webapp_audit_logs_created\` (\`created_at\`),
        KEY \`webapp_audit_logs_user\` (\`user_email\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_integrations\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`provider\` varchar(32) NOT NULL,
        \`name\` varchar(255) NOT NULL,
        \`config\` text NOT NULL,
        \`status\` varchar(32) NOT NULL DEFAULT 'pending',
        \`status_message\` varchar(500),
        \`checked_at\` timestamp NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_integration_links\` (
        \`integration_id\` int NOT NULL,
        \`data\` mediumtext NOT NULL,
        \`local\` int NOT NULL DEFAULT 0,
        \`total\` int NOT NULL DEFAULT 0,
        \`updated_at\` timestamp NULL,
        PRIMARY KEY (\`integration_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_homepod_spotify\` (
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`data\` mediumblob NOT NULL,
        PRIMARY KEY (\`integration_id\`, \`device_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_homepod_volumes\` (
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`volume\` int NOT NULL,
        PRIMARY KEY (\`integration_id\`, \`device_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_homepod_playing\` (
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`playing\` text NOT NULL,
        PRIMARY KEY (\`integration_id\`, \`device_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_device_states\` (
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`state\` text NOT NULL,
        \`changed_at\` timestamp NULL,
        PRIMARY KEY (\`integration_id\`, \`device_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_device_events\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`text\` varchar(255) NOT NULL,
        \`user_email\` varchar(255),
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`webapp_device_events_device\` (\`integration_id\`, \`device_id\`, \`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_dashboards\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`token\` varchar(64) NOT NULL,
        \`layout\` mediumtext NOT NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`webapp_dashboards_token\` (\`token\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_ai_talks\` (
        \`kind\` varchar(20) NOT NULL,
        \`target_id\` int NOT NULL,
        \`messages\` mediumtext NOT NULL,
        PRIMARY KEY (\`kind\`, \`target_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_user_homes\` (
        \`user_id\` int NOT NULL,
        \`dashboard_id\` int NOT NULL,
        PRIMARY KEY (\`user_id\`),
        CONSTRAINT \`webapp_user_homes_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`webapp_user_homes_dashboard_fk\` FOREIGN KEY (\`dashboard_id\`) REFERENCES \`webapp_dashboards\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_dashboard_numbers\` (
        \`dashboard_id\` int NOT NULL,
        \`number\` int NOT NULL,
        PRIMARY KEY (\`dashboard_id\`),
        UNIQUE KEY \`webapp_dashboard_numbers_number\` (\`number\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_dashboard_old_numbers\` (
        \`number\` int NOT NULL,
        \`dashboard_id\` int NOT NULL,
        PRIMARY KEY (\`number\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_areas\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`icon\` varchar(40) NOT NULL,
        \`sort\` int NOT NULL DEFAULT 0,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_device_areas\` (
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`area_id\` int NOT NULL,
        PRIMARY KEY (\`integration_id\`, \`device_id\`),
        KEY \`webapp_device_areas_area\` (\`area_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_zones\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`latitude\` double NOT NULL,
        \`longitude\` double NOT NULL,
        \`radius\` int NOT NULL,
        \`home\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_people\` (
        \`user_id\` int NOT NULL,
        \`phone\` text,
        \`latitude\` double DEFAULT NULL,
        \`longitude\` double DEFAULT NULL,
        \`accuracy\` double DEFAULT NULL,
        \`altitude\` double DEFAULT NULL,
        \`speed\` double DEFAULT NULL,
        \`located_at\` timestamp NULL DEFAULT NULL,
        \`problem\` varchar(20) DEFAULT NULL,
        \`seen_at\` timestamp NOT NULL,
        PRIMARY KEY (\`user_id\`),
        CONSTRAINT \`webapp_people_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_people_zones\` (
        \`user_id\` int NOT NULL,
        \`zone_id\` int NOT NULL,
        \`inside\` tinyint(1) NOT NULL,
        \`since\` timestamp NOT NULL,
        PRIMARY KEY (\`user_id\`, \`zone_id\`),
        CONSTRAINT \`webapp_people_zones_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`webapp_people_zones_zone_fk\` FOREIGN KEY (\`zone_id\`) REFERENCES \`webapp_zones\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_phone_links\` (
        \`user_id\` int NOT NULL,
        \`hash\` varchar(64) NOT NULL,
        \`secret\` varchar(255) NOT NULL,
        PRIMARY KEY (\`user_id\`),
        UNIQUE KEY \`webapp_phone_links_hash\` (\`hash\`),
        CONSTRAINT \`webapp_phone_links_user_fk\` FOREIGN KEY (\`user_id\`) REFERENCES \`webapp_users\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_scenes\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`icon\` varchar(40) NOT NULL,
        \`actions\` mediumtext NOT NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_flows\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`enabled\` tinyint(1) NOT NULL DEFAULT 1,
        \`graph\` mediumtext NOT NULL,
        \`last_run_at\` timestamp NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_flow_runs\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`flow_id\` int NOT NULL,
        \`trigger\` varchar(255) NOT NULL,
        \`result\` varchar(20) NOT NULL,
        \`detail\` text NOT NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`webapp_flow_runs_flow\` (\`flow_id\`, \`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      // utf8mb4_bin: "a" and "A" are two devices
      `CREATE TABLE IF NOT EXISTS \`webapp_sample_series\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`integration_id\` int NOT NULL,
        \`device_id\` varchar(100) NOT NULL,
        \`entity\` varchar(70) NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`webapp_sample_series_entity\` (\`integration_id\`, \`device_id\`, \`entity\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
      `CREATE TABLE IF NOT EXISTS \`webapp_samples\` (
        \`series_id\` int NOT NULL,
        \`at\` timestamp NOT NULL,
        \`value\` double NOT NULL,
        PRIMARY KEY (\`series_id\`, \`at\`),
        CONSTRAINT \`webapp_samples_series\` FOREIGN KEY (\`series_id\`) REFERENCES \`webapp_sample_series\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_floorplans\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`plan\` mediumtext NOT NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS \`webapp_dashboard_images\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`dashboard_id\` int NOT NULL,
        \`type\` varchar(20) NOT NULL,
        \`data\` mediumtext NOT NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`webapp_dashboard_images_dashboard\` (\`dashboard_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      // The default groups' own descriptions only repeated what they open, which their rows show (v0.1.191)
      "UPDATE `webapp_permission_groups` SET `description` = NULL WHERE `description` IN ('Access to the admin area', 'Access to the user area')",
      // The AI settings of the System section, keys included (removed in v0.1.187)
      "DELETE FROM `webapp_settings` WHERE `key` IN ('openai_enabled', 'openai_apiKey', 'openai_model', 'anthropic_enabled', 'anthropic_apiKey', 'anthropic_model', 'feature_ai')",
      // The name is fixed (its settings were removed in v0.1.236)
      "DELETE FROM `webapp_settings` WHERE `key` IN ('webapp_name', 'webapp_tab_title', 'webapp_icon')",
    ];
    for (const sql of stmts) {
      await db.execute(sql as unknown as Parameters<typeof db.execute>[0]);
    }

    await (await import("./lib/floorplan/store")).moveFirstFloorplan();
    await (await import("./lib/db/leaner")).makeLeaner();

    // The switches of Settings → Features (removed in v0.1.207). Microsoft sign-in switched off there stays off
    {
      const { getSetting, saveFormSetting } = await import("./lib/encryption");
      const { settings } = await import("./lib/db/schema");
      const { inArray } = await import("drizzle-orm");
      if (await getSetting("feature_m365") === "false") await saveFormSetting("m365_enabled", "false");
      await db.delete(settings).where(inArray(settings.key, ["feature_users", "feature_notifications", "feature_m365", "feature_email", "feature_audit"]));
    }

    // Create the default permission groups on a fresh install
    {
      const { permission_groups } = await import("./lib/db/schema");
      const { DEFAULT_GROUPS } = await import("./lib/permissions");
      const { sql: dsql } = await import("drizzle-orm");
      const [{ n }] = await db.select({ n: dsql<number>`COUNT(*)` }).from(permission_groups);
      if (!Number(n)) {
        await db.insert(permission_groups).values(DEFAULT_GROUPS.map(g => ({ name: g.name, permissions: JSON.stringify(g.permissions) })));
      }
    }

    // Create the system admin and user accounts from env vars (once)
    {
      const { users, permission_groups, user_groups } = await import("./lib/db/schema");
      const { DEFAULT_GROUPS } = await import("./lib/permissions");
      const { eq, or } = await import("drizzle-orm");
      const bcrypt = (await import("bcrypt")).default;
      const [adminGroup, userGroup] = DEFAULT_GROUPS;
      const accounts = [
        { username: process.env.TIBERIUS_ADMIN_USERNAME, password: process.env.TIBERIUS_ADMIN_PASSWORD, group: adminGroup.name },
        { username: process.env.TIBERIUS_USER_USERNAME, password: process.env.TIBERIUS_USER_PASSWORD, group: userGroup.name },
      ];
      for (const { username, password, group } of accounts) {
        if (!username || !password) continue;
        // Renamed in Security → Users, it is still known by its email, which was the username
        const [existing] = await db.select({ id: users.id }).from(users).where(or(eq(users.username, username), eq(users.email, username))).limit(1);
        if (existing) continue;
        const [g] = await db.select({ id: permission_groups.id }).from(permission_groups).where(eq(permission_groups.name, group)).limit(1);
        if (!g) {
          console.error(`[auth] Cannot create system account "${username}": group "${group}" does not exist`);
          continue;
        }
        const [{ id }] = await db.insert(users).values({ email: username, username, source: "local", passwordHash: await bcrypt.hash(password, 12) }).$returningId();
        await db.insert(user_groups).values({ userId: id, groupId: g.id });
        console.log(`[auth] Created system account "${username}" in group "${group}"`);
      }
    }

    if (!process.env.TIBERIUS_ENCRYPTION_KEY) console.error("[settings] TIBERIUS_ENCRYPTION_KEY is not set: saved passwords and sign-ins are not protected. Set it before adding any; what was saved without it has to be entered again");
    if (process.env.TZ && !(await import("./lib/datetime")).isTimezone(process.env.TZ)) console.error(`[settings] TZ="${process.env.TZ}" is not a timezone: UTC is used`);

    // Warn about an invalid M365 secret expiry date from env
    if (process.env.TIBERIUS_M365_EXPIRY_DATE) {
      const { parseStoredDate } = await import("./lib/datetime");
      if (!parseStoredDate(process.env.TIBERIUS_M365_EXPIRY_DATE)) {
        console.warn(`[M365] TIBERIUS_M365_EXPIRY_DATE="${process.env.TIBERIUS_M365_EXPIRY_DATE}" is not a valid dd-mm-yyyy date`);
      }
    }
  } catch (err) {
    // Any other failure here would leave the app broken until restarted by hand (Next.js never runs this hook again),
    // so end the process with a clear message; Docker (restart: unless-stopped) starts it again cleanly.
    const cause = (err as { cause?: { message?: string } })?.cause?.message;
    console.error("[db] Database setup failed; exiting so the container restarts:", cause ?? (err instanceof Error ? err.message : err));
    process.exit(1);
  }

  const checks: { name: string; check: () => Promise<void> }[] = [];

  checks.push({
    name: "Database",
    check: async () => {
      const { db } = await import("./lib/db");
      await db.execute("SELECT 1" as unknown as Parameters<typeof db.execute>[0]);
    },
  });

  if (process.env.TIBERIUS_SMTP_ENABLED === "true") {
    checks.push({
      name: "SMTP",
      check: async () => {
        const nodemailer = await import("nodemailer");
        const { getSetting } = await import("./lib/encryption");
        const [host, port, ssl, user, password] = await Promise.all([
          getSetting("smtp_host"),
          getSetting("smtp_port"),
          getSetting("smtp_ssl"),
          getSetting("smtp_user"),
          getSetting("smtp_password"),
        ]);
        if (!host) throw new Error("SMTP not configured");
        // Same transport options as the admin "Test Connection" route
        const t = nodemailer.default.createTransport({
          host,
          port: Number(port ?? 587),
          secure: ssl === "true",
          auth: user && password ? { user, pass: password } : undefined,
        });
        await t.verify();
      },
    });
  }

  if (process.env.TIBERIUS_M365_ENABLED === "true") {
    checks.push({
      name: "M365",
      check: async () => {
        const { getSetting } = await import("./lib/encryption");
        const clientId = await getSetting("m365_clientId");
        if (!clientId) throw new Error("M365 not configured");
      },
    });
  }

  // Schedule daily M365 client secret expiry reminders
  {
    const MS_PER_DAY = 24 * 60 * 60 * 1000;

    async function checkM365Expiry() {
      try {
        const { getSetting, setSetting } = await import("./lib/encryption");
        if (!await (await import("./lib/microsoft-login")).isMicrosoftOn()) return;
        const [expiryDate, reminderEmail, reminderDaysStr] = await Promise.all([
          getSetting("m365_expiryDate"),
          getSetting("m365_reminderEmail"),
          getSetting("m365_reminderDays"),
        ]);
        if (!expiryDate || !reminderEmail) return;

        const { parseStoredDate, calendarDateIn, daysBetween, formatCalendarDate, toStoredDate } = await import("./lib/datetime");
        const { getDateTimePrefs } = await import("./lib/datetime-server");
        const expiry = parseStoredDate(expiryDate);
        if (!expiry) {
          console.error(`[M365] Secret expiry date "${expiryDate}" is not a valid dd-mm-yyyy date; skipping reminder`);
          return;
        }
        // "Today" and the days left follow the configured timezone, not the server clock's
        const prefs = await getDateTimePrefs();
        const todayDate = calendarDateIn(new Date(), prefs.timezone);
        const daysRemaining = daysBetween(todayDate, expiry);
        const reminderDays = parseInt(reminderDaysStr ?? "30", 10);
        if (daysRemaining > reminderDays || daysRemaining < 0) return;

        const today = toStoredDate(todayDate);
        const lastSent = await getSetting("m365_reminderLastSent");
        if (lastSent === today) return;

        const { sendMail } = await import("./lib/mail");
        const { APP_NAME } = await import("./lib/webapp-shared");
        const dayLabel = `${daysRemaining} day${daysRemaining !== 1 ? "s" : ""}`;
        const expiryShown = formatCalendarDate(expiry, prefs);

        const sent = await sendMail(reminderEmail, `Action required: M365 client secret expires in ${dayLabel}`, [
          `Your Microsoft 365 client secret for ${APP_NAME} expires on ${expiryShown} (${dayLabel} remaining).`,
          "",
          "Please renew the secret in the Microsoft Entra admin center and update it under Configuration → Connectivity → Microsoft 365.",
          "",
          `Expiry date: ${expiryShown}`,
          `Days remaining: ${daysRemaining}`,
        ]);
        if (!sent) return;
        await setSetting("m365_reminderLastSent", today);
        console.log(`[M365] Expiry reminder sent to ${reminderEmail} (${dayLabel} remaining)`);
      } catch (err) {
        console.error("[M365] Failed to send expiry reminder:", err);
      }
    }

    const cleanSessions = () => { import("./lib/auth").then(m => m.deleteEndedSessions()).catch(err => console.error("[auth] ended sessions not deleted:", err)); };
    setTimeout(cleanSessions, 60_000);
    setInterval(cleanSessions, MS_PER_DAY);
    // The audit log: a year of it. The devices' history: 90 days
    const cleanLogs = () => { Promise.all([import("./lib/audit").then(m => m.deleteOldAudit()), import("./lib/integrations/history").then(m => m.deleteOldEvents())]).catch(err => console.error("[db] old entries not deleted:", err)); };
    setTimeout(cleanLogs, 90_000);
    setInterval(cleanLogs, MS_PER_DAY);
    // Spotify: its sign-ins end after 180 days
    const checkSpotify = () => { import("./lib/integrations/spotify-expiry").then(m => m.remindSpotify()).catch(err => console.error("[spotify] reminder:", err)); };
    setTimeout(checkSpotify, 60_000);
    setInterval(checkSpotify, MS_PER_DAY);
    // Claude and ChatGPT: a sign-in that isn't renewed for a month ends
    const keepAi = () => { import("./lib/integrations/ai").then(m => m.keepAiSignedIn()).catch(err => console.error("[ai] not renewed:", err)); };
    setTimeout(keepAi, 60_000);
    setInterval(keepAi, MS_PER_DAY);
    // Entra ID groups: who is in them now
    const syncEntra = () => { import("./lib/entra-groups").then(m => m.syncEntraGroups()).catch(err => console.error("[entra] groups not read:", err instanceof Error ? err.message : err)); };
    setTimeout(syncEntra, 60_000);
    setInterval(syncEntra, MS_PER_DAY / 24);
    setTimeout(checkM365Expiry, 60_000);
    setInterval(checkM365Expiry, MS_PER_DAY);
  }

  // The device hub: each integration's push connections and, for what has none, polling; history, graph values, flows
  // and open pages take every change from it
  try { await (await import("./lib/integrations/hub-start")).startDeviceHub(); }
  catch (err) { console.error("[hub] not started:", err); }

  // Automations → Flows: the engine (time, sun and interval cards; device changes from the hub)
  (await import("./lib/automations/engine")).startFlows();

  // Configuration → Settings → Notifications: devices offline, integrations disconnected
  (await import("./lib/notifications/watch")).startNotifier();

  const results = await Promise.allSettled(
    checks.map(({ check }) => Promise.race([check(), new Promise<void>((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))]))
  );

  const col1 = Math.max(...checks.map(c => c.name.length)) + 2;
  console.log("\n┌" + "─".repeat(col1 + 12) + "┐");
  console.log("│ Service" + " ".repeat(col1 - 7) + "Status     │");
  console.log("├" + "─".repeat(col1 + 12) + "┤");
  checks.forEach(({ name }, i) => {
    const ok = results[i].status === "fulfilled";
    const status = ok ? "✅ OK      " : "❌ FAIL    ";
    console.log(`│ ${name.padEnd(col1)}${status}│`);
  });
  console.log("└" + "─".repeat(col1 + 12) + "┘\n");
}
