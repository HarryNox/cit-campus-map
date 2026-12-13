<!-- 出典とデータの確認日、このサイトについての説明 -->
<script lang="ts">
  import { buildingDetails, campus, findBuilding } from '../lib/data.ts';

  interface Props {
    onclose: () => void;
  }

  let { onclose }: Props = $props();

  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    dialog?.showModal();
  });

  const details = [...buildingDetails.values()].map((d) => ({
    name: findBuilding(d.building)?.name ?? d.building,
    detail: d,
  }));
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="about-title">
  <h2 id="about-title">このサイトについて</h2>
  <p>
    千葉工業大学 新習志野キャンパスの建物と教室の場所を調べるための、個人が作成した<strong>
      非公式
    </strong>のサイトです。大学が運営するものではありません。図やデータは公式資料をもとに作成したもので、誤りや古い情報を含むことがあります。正確な情報は大学の案内を確認してください。
  </p>

  <h3>位置情報の扱い</h3>
  <ul>
    <li>
      「現在地」「現在地から」を押したときだけ、端末の位置情報（GPS
      など）を使います。使う前にブラウザが許可を求めます。
    </li>
    <li>
      位置は<strong>
        この端末の中だけで
      </strong>、地図上の位置と最寄りの入口を求めるのに使います。サーバーなどへ送信したり、保存・記録したりしません。
    </li>
    <li>
      現在地は屋外での建物単位の目安です。建物の中の位置や階は分かりません。「現在地から」の経路は、現在地に最も近い建物の入口（推定）を出発地にします。
    </li>
    <li>
      全体図を表示しているあいだだけ位置を追い、ほかの画面に移るか「現在地を止める」を押すと止めます。許可はブラウザの設定でいつでも取り消せます。
    </li>
  </ul>

  <h3>オフラインでの利用</h3>
  <p>
    一度開くと、地図とデータが端末に保存され、電波の届かない場所でも表示・検索・経路の案内ができます。新しい版が公開されると、画面の上部に「新しい版があります」と出ます。「更新」を押すと切り替わります。
  </p>

  <h3>出典</h3>
  <ul>
    {#each campus.sources as source (source.id)}
      <li>
        {#if source.url}
          <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
        {:else}
          {source.title}
        {/if}
        （{source.publisher}{source.license ? `、${source.license}` : ''}）
        {#if source.note}<br /><span class="note">{source.note}</span>{/if}
      </li>
    {/each}
  </ul>

  <h3>データの最終確認日</h3>
  <ul>
    <li>
      全体図・建物の一覧: {campus.lastVerified}<br /><span class="note">
        {campus.verificationNote}
      </span>
    </li>
    {#each details as { name, detail } (detail.building)}
      <li>
        {name}のフロア図・部屋: {detail.lastVerified}<br /><span class="note">
          {detail.verificationNote}
        </span>
      </li>
    {/each}
  </ul>

  <form method="dialog">
    <button type="submit">閉じる</button>
  </form>
</dialog>

<style>
  dialog {
    width: min(92vw, 560px);
    max-height: 85vh;
    padding: 16px 18px;
    border: none;
    border-radius: 12px;
    font-size: 0.9rem;
    line-height: 1.7;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  h2 {
    margin: 0 0 8px;
    font-size: 1.1rem;
  }

  h3 {
    margin: 14px 0 4px;
    font-size: 0.95rem;
  }

  ul {
    margin: 0;
    padding-left: 1.2em;
  }

  .note {
    color: #555;
    font-size: 0.8rem;
  }

  form {
    margin-top: 16px;
    text-align: right;
  }

  form button {
    padding: 8px 18px;
    border: 1px solid #888;
    border-radius: 6px;
    background: #fff;
    cursor: pointer;
  }
</style>
