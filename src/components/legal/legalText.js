// The privacy policy and terms (DRAFT: to be reviewed by Paul before relying
// on the wording). Written from what the app actually does: play chips only,
// email used only for cloud save, what is stored, where, and how to delete it.
// Plain data so the pages and tests share it.

export const LEGAL_UPDATED = 'December 31, 2026';
export const LEGAL_DRAFT = true;

// Added Jan 2 2027 for the app stores (APP_READINESS.md blocker 5), also a
// draft: sections marked draft: true show a "Draft" tag on the page until Paul
// has reviewed them. The contact line is a placeholder for Paul to fill in.
export const CONTACT_LINE = 'Contact: [Paul to fill in]';
// How to delete the account, the same steps on both pages.
export const DELETE_STEPS = [
  'Open Profile (your avatar at the top), then Your data.',
  'Tap Delete account and confirm. Your cloud save and your sign-in are deleted, then this device is erased.',
  'Not signed in? Profile → Your data → Erase this device removes everything the app keeps in this browser.',
];

export const PRIVACY = [
  { h: 'The short version', p: [
    'Poker Trainer is a free practice app that uses play chips only. There is no real money, no ads and no selling of anyone\'s information.',
    'Your progress is kept in your own browser. If you choose to sign in to cloud save, a copy is kept on our database so it follows you to other devices.',
  ] },
  { h: 'What is stored on your device', p: [
    'Your chip bank and free-chip claims, items you bought and wear, your name and avatar, your Trainer results, mistakes and review queue, your Bots hand history and Sit & Go record, your lifetime stats, hands you reviewed, your settings, and notes that bring you back to where you were after a reload.',
    'This stays in your browser\'s storage. Clearing your browser\'s site data, or using Profile → Your data → Erase this device, removes it.',
  ] },
  { h: 'Cloud save (optional)', p: [
    'If you sign in to cloud save, we keep your email address (to send your sign-in link or code) and a copy of the progress listed above. Sign-in is handled by Supabase Auth. Your save is kept in one row of our Supabase database that only your account can read or change.',
    'We use your email only to sign you in. We don\'t send newsletters or share it.',
  ] },
  { h: 'Friends tables', p: [
    'A table you host or join is kept on our Supabase server while it is open: the players\' names, avatars and items, seats, chips, the cards and the table chat. Tables are cleared when the host closes them, or after 2 days nobody used them.',
  ] },
  { h: 'Reports on players', draft: true, p: [
    'If you report a player at a Friends table, we keep the table code, the player\'s name at the table, the last 20 chat messages of that table, a scrambled id for you and for them that works only at that table (not your name, account or email), and the time. We read reports to deal with abuse.',
    'Typed chat passes through a word filter on our server. "Hide this player\'s messages" is kept on your device only.',
  ] },
  { h: 'Feedback', p: [
    'If you send feedback, we keep your message, the kind of message, the contact address you typed (if any), the screen you sent it from and your browser\'s name and version.',
    'To stop one browser from sending a flood of messages, feedback and error reports carry a random id made by this browser (not linked to your name, account or cloud save) and a scrambled form of your internet address (the address itself is never kept).',
  ] },
  { h: 'Error reports', p: [
    'When the app hits an error, it sends a short report so we can fix it: the error\'s message, the lines of the app\'s own code where it happened, the screen you were on, the app\'s version, and the random id above. It holds nothing you typed and no cards, chips or account details.',
  ] },
  { h: 'Reminders', p: [
    'If you turn on reminders in Settings, the app shows a notice on this device when review spots are due. It is worked out on your device; nothing is sent to us for it.',
  ] },
  { h: 'Usage counts', p: [
    'We count page views to see which parts of the app get used, without cookies and without anything that identifies you (Vercel Web Analytics). No other analytics or tracking is used, apart from the error reports above.',
  ] },
  { h: 'Deleting your data', p: [
    'Profile → Your data → Delete account deletes your cloud save and your sign-in, then erases this device. Signed out, Erase this device removes everything the app keeps in this browser. Download my data gives you a copy first.',
  ] },
  { h: 'How to delete your account', draft: true, steps: DELETE_STEPS, p: [] },
  { h: 'Adults only', draft: true, p: [
    'Poker Trainer is for adults (18 and over). It is a poker game with play chips, which app stores rate as frequent simulated gambling. We don\'t knowingly keep information from anyone under 18.',
  ] },
  { h: 'Changes', p: [
    'If this policy changes, the date at the top changes too. Questions: use Help → Send feedback.',
  ] },
  { h: 'Contact', draft: true, p: [CONTACT_LINE] },
];

export const TERMS = [
  { h: 'Play chips only', p: [
    'Everything in Poker Trainer uses play chips. They have no value, can\'t be bought, sold, traded or cashed out, and aren\'t a prize of any kind. Nothing here is gambling.',
  ] },
  { h: 'Adults only', draft: true, p: [
    'Poker Trainer is for adults (18 and over).',
  ] },
  { h: 'Using the app', p: [
    'You may use Poker Trainer for your own practice and fun. Please don\'t try to break it, overload it, get into other people\'s accounts or tables, or use it to harass anyone.',
    'At Friends tables, be kind in the chat. The host can mute or remove players.',
  ] },
  { h: 'Chat and reports', draft: true, p: [
    'No hate, harassment, threats or sexual content in the chat. A word filter stars out the worst words. Tap a player\'s seat to hide their messages on your screen or to report them; a report sends us the last 20 chat messages. We may remove players or tables that break these terms.',
  ] },
  { h: 'Advice is for practice', p: [
    'Grades, charts and advice come from the app\'s own model of solid play. They are meant for learning and can be wrong. They are not a promise of results anywhere else.',
  ] },
  { h: 'Your progress', p: [
    'We try to keep your progress safe, but the app is provided as it is, without guarantees. Play chips or progress may be lost or reset, for example if browser data is cleared.',
  ] },
  { h: 'Accounts', p: [
    'You can delete your cloud save account at any time from Profile → Your data. We may remove tables or accounts that break these terms.',
  ] },
  { h: 'How to delete your account', draft: true, steps: DELETE_STEPS, p: [] },
  { h: 'Changes', p: [
    'These terms may change. The date at the top changes when they do.',
  ] },
  { h: 'Contact', draft: true, p: [CONTACT_LINE] },
];
