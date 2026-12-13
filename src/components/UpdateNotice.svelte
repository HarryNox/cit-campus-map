<!--
  Service Worker を登録し、オフラインで使えるようになったときと、新しい版が公開されたときに知らせる。
  新しい版は「更新」を押したときに切り替える(押さなければ、次に開き直したときに切り替わる)
-->
<script lang="ts">
  import { registerSW } from 'virtual:pwa-register';

  /** 開いたままのときに新しい版を確かめる間隔(ミリ秒) */
  const UPDATE_CHECK_MS = 60 * 60 * 1000;
  /** 「オフラインでも使えます」を出しておく時間(ミリ秒) */
  const OFFLINE_READY_MS = 5000;

  let needRefresh = $state(false);
  let offlineReady = $state(false);
  let updating = $state(false);
  let updateSW: ((reload?: boolean) => Promise<void>) | undefined;

  $effect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let hide: ReturnType<typeof setTimeout> | undefined;
    updateSW = registerSW({
      onNeedRefresh() {
        needRefresh = true;
      },
      onOfflineReady() {
        offlineReady = true;
        hide = setTimeout(() => (offlineReady = false), OFFLINE_READY_MS);
      },
      onRegisteredSW(_url, registration) {
        if (registration) timer = setInterval(() => void registration.update(), UPDATE_CHECK_MS);
      },
    });
    return () => {
      clearInterval(timer);
      clearTimeout(hide);
    };
  });

  async function update() {
    updating = true;
    // 待機中の新しい Service Worker に切り替え、切り替わったらページを読み直す
    await updateSW?.(true);
  }
</script>

{#if needRefresh}
  <div class="notice" role="status" data-testid="update-notice">
    <span>新しい版があります。</span>
    <button type="button" class="primary" onclick={update} disabled={updating}>
      {updating ? '更新中…' : '更新'}
    </button>
    <button type="button" onclick={() => (needRefresh = false)}>あとで</button>
  </div>
{:else if offlineReady}
  <div class="notice" role="status" data-testid="offline-ready">
    <span>オフラインでも使えるようになりました。</span>
    <button type="button" onclick={() => (offlineReady = false)}>閉じる</button>
  </div>
{/if}

<style>
  /* 地図の上の現在地の表示などに重ならないよう、浮かせずにヘッダーの下の帯として出す */
  .notice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    background: #1d2433;
    color: #fff;
    font-size: 0.8rem;
  }

  .notice span {
    flex: 1;
  }

  button {
    flex: none;
    padding: 4px 10px;
    border: 1px solid #8a94a8;
    border-radius: 6px;
    background: transparent;
    color: #fff;
    font-size: 0.8rem;
    cursor: pointer;
  }

  .primary {
    border-color: #fff;
    background: #fff;
    color: #1d2433;
    font-weight: 700;
  }
</style>
