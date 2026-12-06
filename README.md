# Replay Workshop

A React storefront for retro-tech repair services with an ASP.NET Core API and SQLite. The API serves the catalog, validates registration and login, and manages authenticated sessions.

## Run locally

Requires Node.js 22.22 or newer and the .NET 10 SDK. Start the API and frontend in separate terminals from the project root.

```sh
dotnet run --project server/Replay.Api --urls http://127.0.0.1:5080
```

```sh
npm install
npm run dev
```

Open the URL Vite prints. To preview the build, use `npm run build` and `npm run preview` with the API still running.

SQLite initializes and seeds the catalog in `.replay-data/accounts.sqlite`. Set `REPLAY_DB_PATH` to use another database file. Lab 2 accounts keep their existing passwords. The API upgrades their password hashes on the first successful login. Sign in again to start a Lab 3 session.

The schema contains `Users`, `Roles`, `Services`, `Appointments`, and `Payments`. The app uses the first three for accounts and the catalog. Appointment scheduling and payment processing are outside the current storefront workflow.

## Workshop photography

The Lab 3 interface uses original generated repair-bench imagery in `public/services/`. The collection depicts cassette transport service, console diagnostics, instant-camera cleaning, CRT testing, and music-player maintenance.

## Lab 1 and 2 product photo sources

- [Sony Sports Walkman](https://retrospekt.com/products/sony-sports-walkman-wm-fs493-am-fm-yellow-portable-cassette-player)
- [Nintendo Game Boy Color](https://upload.zhangjiquan.com/images/device/nintendo-game-boy-color.png)
- [Polaroid 600](https://retrospekt.com/products/polaroid-600-green-and-pink-swirl-instant-film-camera)
- [Apple iMac G3](https://electronicliteraturelab.org/img/retro-computing/bondi-imacg3.png)
- [Apple iPod Mini](https://retrospekt.com/products/apple-ipod-mini-2nd-generation-mp3-player)
