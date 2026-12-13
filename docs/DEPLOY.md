# Cloudflare Pages へのデプロイ手順

GitHub のリポジトリ `cit-campus-map` を Cloudflare Pages に連携すると、以後は push のたびに自動でビルドと公開が行われます。
この作業はブラウザで一度だけ行います。所要のものは Cloudflare アカウント(無料)と GitHub アカウントです。

## 設定値の一覧

| 項目                   | 値                              |
| ---------------------- | ------------------------------- |
| Project name           | `cit-campus-map`                |
| Production branch      | `main`                          |
| Framework preset       | `None`                          |
| Build command          | `npm run build`                 |
| Build output directory | `dist`                          |
| Root directory         | 空欄のまま                      |
| 環境変数               | `NODE_VERSION` = `26.15.0`      |

## 事前の確認

- GitHub の `cit-campus-map` に `main` ブランチが push されていること
- そのコミットの CI が成功していること(GitHub の Actions タブで緑のチェック)

## 手順

1. [Cloudflare ダッシュボード](https://dash.cloudflare.com/) にログインします。アカウントがなければ先に作成し、メールアドレスを確認します。
2. 左のメニューから **Workers & Pages** を開きます。
3. **Create application**(表示される場合)を選びます。
4. 最初に表示されるのは Workers の作成画面です。**画面の下のほう**にある Pages へ進むリンク(**Get started** または **Continue to Pages**)を選びます。
5. **Import an existing Git repository** を選びます。
6. **GitHub** を選びます。GitHub の画面に移ったら次を行います。
   - Cloudflare Workers & Pages アプリを認可(Authorize)します。
   - アプリをインストール(Install)します。**Only select repositories** を選び、`cit-campus-map` だけを許可することを推奨します。
7. Cloudflare に戻ったら `cit-campus-map` を選び、**Begin setup** を押します。
   - 一覧にない場合は、GitHub の [Installed GitHub Apps](https://github.com/settings/installations) で Cloudflare Workers & Pages の **Configure** を開き、リポジトリを追加します。
8. **Set up builds and deployments** で、上の「設定値の一覧」のとおりに入力します。
   - **Project name** は公開 URL(`<Project name>.pages.dev`)になります。あとから変更できないので、ここで決めてください。
   - **Environment variables** を開き、`NODE_VERSION` に `26.15.0` を追加します。
9. **Save and Deploy** を押します。ビルドログが流れ、成功すると公開 URL が表示されます。

## 公開の確認

1. 表示された `*.pages.dev` の URL を開きます。
2. 「新習志野キャンパスマップ」と「準備中」が表示されれば完了です(P0 の完了条件)。
3. 反映直後は DNS エラーになることがあります。数分待つか、別の端末で開いてください。

## Node.js のバージョン指定

バージョンはリポジトリの [.nvmrc](../.nvmrc) で指定しており、Cloudflare Pages はこのファイルを読み取ります。
手順 8 の環境変数 `NODE_VERSION` は、指定を確実にするための併記です。
バージョンを上げるときは `.nvmrc` と環境変数の**両方**を同じ値に更新してください
(環境変数は、プロジェクトの **Settings** > **Variables and Secrets** で変更します)。

## 連携後の動作

- `main` への push は本番環境にデプロイされます。
- それ以外のブランチへの push と Pull Request には、プレビュー用の URL が発行されます(fork からの Pull Request は対象外)。
- GitHub Actions の CI と Cloudflare のビルドは独立して動きます。**CI が失敗していても、ビルドが通ればデプロイされます。** 変更は Pull Request にして、CI が緑であることを確認してから `main` にマージしてください。
- コミットメッセージの先頭に `[CF-Pages-Skip]` を付けると、そのコミットはデプロイされません。

## うまくいかないとき

| 症状                                   | 確認すること                                                        |
| -------------------------------------- | ------------------------------------------------------------------- |
| ビルドが Node のバージョンで失敗する   | ビルドログの Node のバージョンと、環境変数 `NODE_VERSION` の値      |
| ビルドは成功するがページが表示されない | Build output directory が `dist` になっているか                     |
| リポジトリが一覧に出ない               | GitHub アプリのインストール先と、許可したリポジトリ                 |
| push してもデプロイされない            | **Settings** > **Build** > **Branch control** の本番ブランチと有効化 |

設定はあとから **Settings** > **Build** で変更できます。

## 参考

- [Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/)
- [GitHub integration](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)
- [Build image(Node.js のバージョン指定)](https://developers.cloudflare.com/pages/configuration/build-image/)

Cloudflare は新規の Web アプリには Workers Builds を推奨していますが、本プロジェクトは計画どおり Pages(`*.pages.dev`)を使います。
ダッシュボードの画面構成は変わることがあります。上の手順は 2026 年 12 月時点の公式ドキュメントに基づきます。
