// Initial editable site content. Runs once; after that the admin panel owns it.
export const SETTING_DEFAULTS = {
  hero_headline: 'YOUR COMMUNITY. YOUR CONNECTION. YOUR NEXUS.',
  hero_subtitle: 'Discover a better way to connect, communicate and build communities. Shark Nexus brings your conversations, gaming groups and communities together in one powerful platform.',
  showcase_title: 'Everything your crew needs, in one current',
  showcase_intro: 'Chat, talk, stream and organise without juggling five different apps.',
  about_body: `Shark Nexus is built by Shark Gaming Technologies, a company focused on one idea: the places where players gather should feel as good as the games they play.

## What we are building
A communication and community platform where conversations, voice, video and events live side by side, with tools that let community owners run their spaces properly.

## What we believe
- **Community first.** Owners and moderators deserve real controls, not workarounds.
- **Clarity over clutter.** Features should be easy to find and easy to ignore.
- **Free to use.** There is nothing to pay.
- **Respect for your data.** We collect what we need to run the service, and we do not sell it.`,
  system_requirements: `## Minimum
- Windows 10 (64-bit, version 22H2) or Windows 11
- x64 processor, 2 GHz dual core
- 4 GB RAM
- 500 MB free disk space
- Broadband internet connection

## Recommended
- Windows 11 (64-bit)
- x64 processor, quad core
- 8 GB RAM
- Headset or microphone, and a webcam for video calls`,
  install_instructions: `- Download the Windows x64 installer from this page.
- Open the downloaded file from your Downloads folder.
- Check the publisher and, if shown here, compare the SHA-256 checksum.
- Follow the on-screen steps and choose an install location.
- Launch Shark Nexus and sign in with your account.`,
  contact_note: 'Send us a message and our team will reply by email. Signed-in users can also open a support ticket and follow replies in their dashboard.',
  services_title: 'Our Services',
  services_intro: '',
  services_enabled: '1',
  discord_url: '',
  privacy_body: `This policy explains how Shark Gaming Technologies ("we") handles personal data on the Shark Nexus website and services.

## Data we collect
- Account data: email address, username, display name and a salted hash of your password.
- Profile data you choose to add, such as a bio or country.
- Support tickets and contact form messages you send us.
- Technical data needed to keep you signed in and protect the service, including browser type and IP address in security logs.

## Why we use it
We use personal data to provide your account, answer support requests, prevent abuse and meet legal obligations.

## Cookies
We use only essential cookies: one to keep you signed in and one to protect forms against forgery.

## Retention and your rights
We keep data while your account is open. Under UK GDPR you may ask to access, correct, export or delete your data. Use the Contact page to make a request. You may also complain to the Information Commissioner's Office.`,
  terms_body: `These terms govern your use of the Shark Nexus website and services provided by Shark Gaming Technologies.

## Your account
You must be at least 13 years old. Keep your password secure; you are responsible for activity on your account.

## Acceptable use
- No harassment, hate speech, threats or illegal content.
- No malware, spam, cheating tools or attempts to disrupt the service.
- No impersonation of other people or of Shark Gaming Technologies.

## Suspension
We may suspend accounts that break these terms or put other users at risk.

## Liability
The service is provided with reasonable care and skill. We do not exclude liability where the law does not allow it.

## Changes
We may update these terms and will publish the new version on this page. These terms are governed by the law of England and Wales.`,
};

const PLANS = [
  ['free', 'Free', 'Everything you need to get your crew talking', 0, 0,
    'Standard messaging\nCommunity access\nVoice communication\nStandard video calls\nBasic customisation\nStandard file uploads'],
  ['pro', 'Nexus Pro', 'Make your profile and client unmistakably yours', 499, 4990,
    'Everything in Free\nPremium themes\nAdvanced profile customisation\nIncreased storage\nHigher upload limits\nAdditional personalisation'],
  ['community', 'Nexus Community Pro', 'Serious tools for people who run communities', 999, 9990,
    'Advanced community analytics\nEnhanced community management\nExpanded storage\nAdvanced automation\nAdditional community branding\nEnhanced moderation analytics'],
];

const FEATURES = [
  ['Instant messaging', 'Fast conversations with replies, reactions, mentions and searchable history.', 'message-square', 'Messaging'],
  ['Private conversations', 'One-to-one messages for the things that are not for the whole server.', 'lock', 'Messaging'],
  ['Group chats', 'Spin up a small group for your squad without creating a community.', 'messages-square', 'Messaging'],
  ['File sharing', 'Drop screenshots, clips and documents straight into the conversation.', 'file-up', 'Messaging'],
  ['Custom emojis', 'Give your community its own visual language.', 'smile-plus', 'Messaging'],
  ['Voice communication', 'Always-open voice rooms with push-to-talk and per-person volume.', 'mic', 'Voice & video'],
  ['Video calls', 'Face-to-face calls for friends, teams and community meet-ups.', 'video', 'Voice & video'],
  ['Screen sharing', 'Share a game, a window or your whole screen for coaching and watch parties.', 'screen-share', 'Voice & video'],
  ['Community creation', 'Start a community in minutes and shape it around your people.', 'users-round', 'Communities'],
  ['Text and voice channels', 'Organise topics and hangouts into clear, separate spaces.', 'hash', 'Communities'],
  ['Events', 'Schedule tournaments, raids and streams, and let members RSVP.', 'calendar-days', 'Communities'],
  ['Gaming communities', 'Spaces made for clans, guilds, teams and looking-for-group.', 'gamepad-2', 'Communities'],
  ['Roles and permissions', 'Decide precisely who can see, speak, post and manage.', 'key-round', 'Safety & control'],
  ['Advanced moderation', 'Filters, timeouts, bans and a clear record of moderator actions.', 'shield-check', 'Safety & control'],
  ['Bots and automation', 'Automate welcomes, reminders and routine housekeeping.', 'bot', 'Safety & control'],
  ['User profiles', 'Show who you are, what you play and how you like to be reached.', 'circle-user-round', 'Personalisation'],
  ['Custom themes', 'Tune colours and layout to match your setup.', 'palette', 'Personalisation'],
  ['Notifications', 'Choose what pings you, per community and per channel.', 'bell-ring', 'Personalisation'],
];

const FAQS = [
  ['Is Shark Nexus free?', 'Yes. The Free plan includes messaging, communities, voice and standard video calls.'],
  ['Which operating systems are supported?', 'The desktop application targets Windows 10 and Windows 11 on x64 processors.'],
];

const HELP = [
  ['accounts', 'Create your Shark Nexus account', 'Choose **Create account**, then enter a username, email address and a password of at least 10 characters. You can change your display name later in Account Settings.'],
  ['accounts', 'Change or reset your password', 'Signed in: open **Security** in your dashboard, enter your current password and a new one.\n\nLocked out: send a Technical support message from the Contact page. An administrator can issue a one-time reset link.'],
  ['downloads', 'Install Shark Nexus on Windows', '- Open the Download page.\n- Download the Windows x64 installer.\n- Run the file and follow the steps.\n\nIf no installer is listed, a release has not been published yet.'],
  ['messaging', 'Private conversations and group chats', 'Private conversations are between you and one other person. Group chats suit small squads. For larger groups with roles and channels, create a community.'],
  ['communities', 'Running a community', 'Set up roles first, then channels. Give moderators only the permissions they need, and write down your rules where new members will see them.'],
  ['voice-video', 'Fix microphone or camera problems', '- In Windows Settings, open Privacy & security and allow microphone and camera access.\n- Check the correct input device is selected.\n- Unplug and reconnect your headset, then restart the application.'],
  ['troubleshooting', 'The application will not start', '- Restart your computer.\n- Make sure Windows is up to date.\n- Reinstall using the latest installer from the Download page.\n\nStill stuck? Open a support ticket with your Windows version and any error message.'],
];

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Sites seeded while subscriptions existed still hold that wording. Runs once, and only touches text nobody has edited.
const OLD_WORDING = [
  ['about_body', '- **Fair pricing.** The essentials are free. Paid plans add room and polish.', '- **Free to use.** There is nothing to pay.'],
  ['about_body', 'we never store your card details.', 'we do not sell it.'],
  ['privacy_body', '- Subscription and payment records: plan, amounts, dates and status.\n', ''],
  ['privacy_body', '## Payments\nPayments are processed by Stripe. Card details are entered on Stripe\'s pages and are never received or stored by us.\n\n', ''],
  ['privacy_body', 'process subscriptions, ', ''],
  ['privacy_body', ' and as long as the law requires for financial records', ''],
  ['terms_body', '## Subscriptions\nPaid plans renew automatically each month or year until cancelled. You can cancel at any time from Subscription Management; your plan stays active until the end of the period already paid. Nothing in these terms limits your statutory rights, including any cooling-off rights under UK consumer law.\n\n', ''],
];

async function removeSubscriptionContent(db) {
  const first = await db.query("INSERT INTO settings VALUES ('subscriptions_removed','1') ON CONFLICT DO NOTHING");
  if (!first.rowCount) return;
  for (const [key, from, to] of OLD_WORDING) await db.query('UPDATE settings SET value = replace(value, $2, $3) WHERE key=$1', [key, from, to]);
  await db.query("UPDATE faqs SET answer = replace(answer, ' Paid plans add storage, personalisation and community tools.', '') WHERE question='Is Shark Nexus free?'");
  // hidden rather than deleted, so an administrator can still see and reuse them
  await db.query("UPDATE faqs SET published=false WHERE question IN ('How do I cancel a paid plan?', 'Do you store my card details?')");
  await db.query("UPDATE help_articles SET published=false WHERE category IN ('subscriptions', 'billing')");
}

export async function seed(db) {
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    await db.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, value]);
  }
  await removeSubscriptionContent(db);
  const done = await db.query("SELECT 1 FROM settings WHERE key='seeded'");
  if (done.rowCount) return;
  for (const [i, p] of PLANS.entries()) {
    await db.query('INSERT INTO plans VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [...p, i]);
  }
  for (const [i, f] of FEATURES.entries()) {
    await db.query('INSERT INTO features (title, summary, icon, category, position) VALUES ($1,$2,$3,$4,$5)', [...f, i]);
  }
  for (const [i, f] of FAQS.entries()) {
    await db.query('INSERT INTO faqs (question, answer, position) VALUES ($1,$2,$3)', [...f, i]);
  }
  for (const [category, title, body] of HELP) {
    await db.query('INSERT INTO help_articles (slug, category, title, body) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [slugify(title), category, title, body]);
  }
  await db.query("INSERT INTO settings VALUES ('seeded','1')");
}
