# Store drafts (App Store and Google Play)

Drafts for Paul to check and paste (OWNER_STEPS.md 15–16). They describe what the
app does on `fix/capacitor-app`. Rules are from the official pages read on Jan 2
2027 for APP_READINESS.md ("Store rules"); re-check them before submitting:
[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/),
[App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/),
[Age ratings](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/),
[Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111),
[Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469),
[Play real-money gambling policy](https://support.google.com/googleplay/android-developer/answer/9877032),
[Play user-generated content](https://support.google.com/googleplay/android-developer/answer/9876937).

## Listing

- **Name:** Poker Trainer
- **Subtitle (Apple, 30):** Practice Texas Hold'em
- **Short description (Google, 80):** Practice Hold'em spots, play bots, and host private play-chip tables.
- **Category:** Games → Card (both stores)
- **Description:**

  Poker Trainer helps you get better at No-Limit Texas Hold'em, with play chips only.

  - Trainer: thousands of practice spots at every seat, street and stack depth. Pick what you'd do and see why it's right or wrong, with the pot odds.
  - Bots: cash tables and Sit & Go tournaments against bots from Beginner to Pros. Replay any hand and see the advice at each of your decisions.
  - Friends: host a private table, send the link, and play together from phones and computers.
  - Review: type in a hand you played anywhere and see the right move at each decision, plus an odds calculator, charts and drills.
  - Your leaks, progress over time, badges and lifetime stats.
  - Cloud save keeps your progress on every device (optional sign-in).

  Play chips have no value and can't be bought, sold or cashed out. There is no real-money gambling, no prizes and no ads. For adults (18+).

- **Keywords (Apple, 100):** poker,holdem,texas holdem,poker trainer,poker practice,gto,poker odds,sit and go,card game
- **Support URL:** https://poker-trainer-opal.vercel.app (Help → Send feedback); add the contact line first (OWNER_STEPS.md 2)
- **Privacy policy URL:** https://poker-trainer-opal.vercel.app/privacy
- **Account deletion URL (Google):** https://poker-trainer-opal.vercel.app/delete-account
- **Price:** Free. No in-app purchases (the chip shop and item shop use play chips only).

## Age rating

Both stores ask about simulated gambling; a poker game with play chips is **frequent
simulated gambling**.

- **Apple questionnaire:** Simulated Gambling: Frequent/Intense. Real-money gambling:
  No. Contests: No. User-generated content: Yes (table chat and player names at
  Friends tables). Unrestricted web access: No. Everything else (violence, mature
  themes, alcohol, etc.): None. Apple's table puts frequent simulated gambling at
  **18+**. The app also says 18+ in its terms.
- **Google (IARC questionnaire):** Gambling: simulated gambling, yes; real money,
  no; can players win anything of value: no. Users can interact (chat): yes, with
  reporting and blocking. Shares location: no. Digital purchases: no. IARC sets the
  rating per region from the answers. Target audience in Play Console: 18 and over.
  Google's policy: an app with simulated gambling may not show gambling ads (the
  app shows no ads).

## Login options (Apple 4.8)

The app offers email (link or 6-digit code), Google, and on iPhone **Sign in with
Apple** (name and email only, email can be hidden). Signing in is optional: every
game works without an account.

## Account deletion (Apple 5.1.1(v), Google)

- In the app: Profile → Your data → Delete account (deletes the sign-in and the cloud
  save, then this device's data).
- Without the app (Google): https://poker-trainer-opal.vercel.app/delete-account,
  with the steps and a request form. Paul deletes requested accounts in Supabase.

## Chat safety (Apple 1.2, Google UGC)

Friends tables have chat and chosen names. The app has: a word filter on typed chat,
Hide this player's messages and Report this player on each player's card (the report
keeps the last 20 chat lines for review), the host's Mute and Remove, watcher chat
off, and published contact details (once the contact line is filled in). Terms and
privacy cover chat and reports. Reports are read in Supabase (`friend_reports`).

## Privacy answers

What the app sends off the phone, and why. Nothing is used for tracking or ads,
nothing is sold, and nothing is shared with other companies except the services
that run the app (Supabase for the database, Apple and Google for push when on).

| Data | When | Linked to the person? | Apple type | Google type |
|------|------|-----------------------|------------|-------------|
| Email address | Signing in to cloud save (optional) | Yes | Contact Info → Email | Personal info → Email |
| Game progress (chips, stats, hand history, settings, name, avatar) | Cloud save, when signed in | Yes | User Content → Other; Gameplay content | App activity → Other; App info → Other |
| Chosen name, avatar and chat lines | Friends tables (kept with the table while it's open; a report keeps the last 20 lines) | No (a random per-phone id, not an account) | User Content → Other | Messages → Other in-app messages |
| Feedback and delete requests | Help → Send feedback, /delete-account (optional email to reply to) | Only if an email is given | User Content → Customer Support | App activity → Other; Personal info → Email |
| Error reports | When the app hits an error (message, code lines, screen, app version, random id; once the client_errors migration is applied) | No | Diagnostics → Crash Data | App info and performance → Crash logs |
| Push token | Only if push is turned on and the player allows it | No (a hash of the per-phone id) | Identifiers → Device ID | Device or other IDs |

- Data is encrypted in transit (HTTPS). People can delete their data (above).
- Website-only: Vercel Web Analytics counts page views on the site; it doesn't run in
  the app.
- Apple App Privacy: "Data Used to Track You": none. "Data Linked to You": Email,
  Gameplay/User content (cloud save). "Data Not Linked to You": chat and names,
  diagnostics, device ID (push).

## Notes for the reviewer

- Poker Trainer is a practice game with play chips only. There is no real-money play,
  no way to buy chips, no prizes and no cash-out. Chips are free: + Chips → Free
  chips gives a package every hour.
- No account is needed: Trainer, Bots, Review and Friends all work signed out.
  Cloud save sign-in: enter any email and use the 6-digit code from the email, or
  Sign in with Apple. (If you prefer a demo account, Paul adds one here.)
- Friends tables: tap Friends → Host a table, then open
  https://poker-trainer-opal.vercel.app on a computer (or a second phone) and join
  with the 5-letter code, or use Add a bot to empty seats to play alone.
- Chat moderation: tap another player's seat → Hide this player's messages / Report this player. The host can
  mute or remove players.
- Account deletion: Profile → Your data → Delete account.
- The app works offline for Trainer, Bots and Review.

## Screenshots to take

Sizes: iPhone 6.9" (1320×2868) and 6.5" (1284×2778), iPad 13" if iPad is offered;
Android phone (1080×1920 or larger) and a 7" and 10" tablet if offered. Upright:

1. Trainer lobby (Quick spots, accuracy, leaks)
2. A Trainer spot at the decision, with the coach's verdict and pot odds
3. Bots cash table mid-hand with the raise slider open
4. Sit & Go result with the prize places
5. Friends table with 4+ players, the chat bubbles and the turn clock
6. Review a hand: How you played it, with the grades
7. Odds calculator with two hands and a flop
8. Profile stats (hands, VPIP, PFR, play style)
9. Hand replayer at one of your decisions
10. (Optional, sideways) the Bots table held sideways

Take them signed out or with a test account, with play chips, no real names in chat.
