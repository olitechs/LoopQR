#!/usr/bin/env node
// Create (or update) a platform admin login.
//
// Requires the Supabase service-role key. Never run this in the browser and
// never commit the key or the password.
//
// Usage (PowerShell):
//   $env:SUPABASE_URL="https://YOUR-PROJECT.supabase.co"
//   $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
//   node scripts/create-platform-admin.mjs --email admin@example.com --password "..." --name "Platform Admin"
//
// Usage (bash):
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/create-platform-admin.mjs --email admin@example.com --password "..." --name "Platform Admin"

import { createClient } from "@supabase/supabase-js";

function arg(name, fallback = undefined) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for --${name}`);
  }
  return value;
}

const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "");
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const email = arg("email");
const password = arg("password");
const name = arg("name", "Platform Admin");

if (!url) throw new Error("Set SUPABASE_URL (or VITE_SUPABASE_URL).");
if (!serviceRoleKey) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY (server-side only).");
if (!email) throw new Error("Pass --email.");
if (!password) throw new Error("Pass --password.");

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findUserByEmail(target) {
  const needle = target.toLowerCase();
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const match = data.users.find((user) => user.email?.toLowerCase() === needle);
    if (match) return match;
    if (data.users.length < 1000) return null;
  }
  throw new Error("Stopped after 100 pages of users; narrow this down manually.");
}

async function main() {
  let user = await findUserByEmail(email);

  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error) throw new Error(`createUser failed: ${error.message}`);
    user = data.user;
    console.log(`Created auth user ${user.id} (${email}).`);
  } else {
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error) throw new Error(`updateUserById failed: ${error.message}`);
    console.log(`Updated existing auth user ${user.id} (${email}).`);
  }

  if (!user) throw new Error("Auth user was not returned.");

  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: user.id, display_name: name, is_platform_admin: true }, { onConflict: "id" });
  if (profileError) throw new Error(`profiles upsert failed: ${profileError.message}`);

  const { data: profile, error: verifyError } = await admin
    .from("profiles")
    .select("id,display_name,is_platform_admin")
    .eq("id", user.id)
    .maybeSingle();
  if (verifyError) throw new Error(`verify failed: ${verifyError.message}`);

  console.log("Platform admin ready:");
  console.log(JSON.stringify(profile, null, 2));
  console.log("Sign in at /super/login.");
}

main().catch((error) => {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
