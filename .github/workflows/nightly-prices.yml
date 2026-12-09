name: Nightly price update

on:
  schedule:
    # 23:30 UTC, Monday to Friday (6:30 pm Eastern in winter, 7:30 pm in summer)
    - cron: '30 23 * * 1-5'
    # Backup run 2 hours later (01:30 UTC, Tuesday to Saturday). If the first run already
    # updated the page, the backup stops after a single Alpha Vantage call.
    - cron: '30 1 * * 2-6'
  workflow_dispatch: {}   # lets you run it by hand from the Actions tab

permissions:
  contents: write
  actions: write   # lets this job start the Pages deploy after it pushes

concurrency:
  group: nightly-prices
  cancel-in-progress: false

jobs:
  update:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: '22'
      - name: Fetch prices and update index.html
        env:
          ALPHAVANTAGE_API_KEY: ${{ secrets.ALPHAVANTAGE_API_KEY }}
        run: node scripts/update-prices.mjs
      - name: Commit and push if the page changed
        id: commit
        run: |
          if git diff --quiet; then echo "No changes."; exit 0; fi
          git config user.name "github-actions[bot]"
          git config user.email "41898283+github-actions[bot]@users.noreply.github.com"
          git commit -am "Nightly price update $(date -u +%Y-%m-%d)"
          git push
          echo "changed=yes" >> "$GITHUB_OUTPUT"
      - name: Redeploy the site
        # A push made by this job does not start other workflows on its own,
        # so start the "Deploy static content to Pages" workflow (static.yml) here.
        if: steps.commit.outputs.changed == 'yes'
        env:
          GH_TOKEN: ${{ github.token }}
        run: gh workflow run static.yml --ref main
