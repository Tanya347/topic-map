# Topic map

A personal map of things to learn. See `PLAN.md` for the phases.

    npm install
    npm run dev:local      # try it with a local database, kept in .data/
    npm run dev            # use the database in .env.local (copy .env.example)

    npm run build && npm test && npm run test:browser

## Deploying

1. In MongoDB Atlas, create a free cluster and a database user, and allow access from anywhere (0.0.0.0/0), because Vercel's addresses change.
2. In this folder:

       npx vercel link
       npx vercel env add MONGODB_URI production
       npx vercel --prod

## How it fits together

- `lib/ops.ts`: every change to the map, used for showing it, saving it and undoing it
- `lib/store.ts`: sends changes to the server in order, and keeps them when there is no signal
- `lib/map/layout.ts`: decides where topics go; `lib/map/engine.ts`: draws the map and handles touch and mouse
- `lib/data.ts`, `app/api/`: the server side

If two devices edit the same field of the same topic, the last save wins.
Restoring a backup on Vercel works up to about 4 MB.

The site has no login: anyone who has the address can see and change the topics.
