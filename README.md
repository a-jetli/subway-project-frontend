# Subway frontend

A live map of the New York City subway with every line and station over an OpenStreetMap street map. Hover or focus a line to highlight it and see its live trains and a strip of its stops; on a phone, a slider along the line takes the strip's place. Click a train to see what MTA last reported about it, or a station for its arrival board. Escape or a click on empty map clears the selection. To plan a trip, search for a place in the top-left box and press Enter, pick it, click "Route", and type a start station or place. The fastest timetable route draws on the map in pink, and step-by-step directions replace the grid of lines. The "?" beside the clock explains the map. It's the web app for the [Java backend](../subway-project), which downloads MTA's schedule and live feeds and serves them as JSON.

Built with React and TypeScript, using Vite. The map is drawn by hand in SVG, with no map library.

## Run it locally

You need Node 24 and the backend running.

1. Start the backend. In `../subway-project`, run `docker compose up -d`, then `mvn compile exec:java`. Wait for `API ready at http://localhost:8080/api/stations`.
2. In this folder, install the exact package versions from the lockfile:

   ```
   npm ci
   ```

3. Start the dev server:

   ```
   npm run dev
   ```

4. Open http://localhost:5173. The dev server forwards every `/api` request to the backend on port 8080.

## Check and build

| Command | Does |
|---|---|
| `npm test` | runs the tests in `src/**/*.test.ts` with Node's built-in test runner |
| `npm run check` | checks the TypeScript types |
| `npm run build` | checks the types and builds the site into `dist/` |

A deployed build needs `VITE_API_BASE` set to the backend's address, for example `VITE_API_BASE=https://api.example.com npm run build`. Vite writes it into the built files, so changing the backend's address means building again.

GitHub Actions runs `npm test` and `npm run build` on every push (`.github/workflows/ci.yml`).

## Credits

Map tiles and place search © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Transit data from the MTA, served through this project's own backend. This app is not made, licensed, or endorsed by the MTA.
