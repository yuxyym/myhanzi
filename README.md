# myhanzi

A Chinese–English dictionary website.

Search by Chinese characters (simplified or traditional), pinyin (with or without tones), jyutping (with or without tones), or English. Looking up a word shows its definition and, for each character in it, the readings, meanings, related words and an interactive stroke-order animation that you can replay or practise by drawing.

It runs on a single [Cloudflare Worker](https://workers.cloudflare.com/) that serves both the website (plain HTML, JavaScript and [Bootstrap](https://getbootstrap.com/)) and the API, with the dictionary stored in a Cloudflare D1 database. The dictionary data is [CC-CEDICT](https://cc-cedict.org/wiki/), refreshed automatically every day by a GitHub Action. Stroke animations use [Hanzi Writer](https://hanziwriter.org/).

## Usage

1. Visit the website using the URL linked to this repository.
2. Type a character, word, pinyin or English word into the search box.
3. Open a word to see each of its characters, and use Animate or Practice to learn the strokes.

## Running it yourself

1. Run these commands:
```sh
git clone https://github.com/yuxyym/myhanzi.git
cd myhanzi
npm install
npm run db:import
npm run dev
```
2. Go to `http://localhost:8787`

## Run it online

1. Fork this repository.
2. Run these commands:
```sh
npx wrangler login
npx wrangler d1 create myhanzi # unless you don't already have a d1 db
```
3. Paste the printed `database_id` into `wrangler.toml`, then commit and push the change.
4. In the Cloudflare dashboard, go to Workers & Pages and create a new Worker by importing your forked repository. Keep the name `myhanzi`, and leave the build settings at their defaults.
5. In Cloudflare, create an API token, and with the following permissions: `Account.D1, Account.Workers Scripts`.
6. In your GitHub repo, create two "Actions secrets and variables":
- `CLOUDFLARE_ACCOUNT_ID`: you can find this by running `npx wrangler whoami`
- `CLOUDFLARE_API_TOKEN`: the API token you created in the previous step
7. In your GitHub repo, manually run the `Update dictionary` workflow.
8. Your website's address is shown on the Worker's page in the Cloudflare dashboard.

After this, Cloudflare redeploys the site whenever you push to `main`, and GitHub refreshes the dictionary every day.

## Third-Party Licenses

See [THIRD-PARTY-LICENSES](./THIRD-PARTY-LICENSES.md) for third-party license notices.

## License

This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).

You are free to use, modify, and distribute this software in accordance with its licence terms.

See [LICENSE](./LICENSE) for the full licence text.

This project is not affiliated with CC-CEDICT or MDBG.