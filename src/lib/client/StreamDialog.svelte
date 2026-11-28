<!-- SPDX-License-Identifier: LicenseRef-Tweakable -->
<!-- Copyright (c) Tweakable - https://tweakable.app/license -->

<script lang="ts">
  //============================================================================
  // StreamDialog.svelte - "Add a stream" / "Edit the stream": a name, an
  // http(s) URL and, optionally, the radio's web site (http(s) too; the Streams
  // list's "Go to site"), Cancel and Save. Checked here first (name and URL
  // required, web addresses), then by the backend; its error, if any, is shown
  // in the dialog, which stays open. Enter saves, Escape cancels.
  //============================================================================

  import { getAppContext } from '$lib/common/context.svelte';
  import { isStreamUrl, type StreamEntry } from '$lib/common/streams';
  import Dialog from './Dialog.svelte';

  interface Props {
    /**
     * The stream to edit; none to add a new one.
     */
    stream?: StreamEntry | null;
    /**
     * Saves; resolves to an error message to show, or null when saved.
     */
    onsave: (name: string, url: string, site: string) => Promise<string | null>;
    onclose: () => void;
  }
  const { stream = null, onsave, onclose }: Props = $props();
  const context = getAppContext();

  // svelte-ignore state_referenced_locally
  let name = $state(stream?.name ?? '');
  // svelte-ignore state_referenced_locally
  let url = $state(stream?.url ?? '');
  // svelte-ignore state_referenced_locally
  let site = $state(stream?.site ?? '');
  let nameError = $state('');
  let urlError = $state('');
  let siteError = $state('');
  let saveError = $state('');
  let saving = $state(false);

  let nameInput: HTMLInputElement | undefined = $state();
  $effect(() => nameInput?.focus());

  async function save(e: SubmitEvent) {
    e.preventDefault();
    nameError = name.trim() ? '' : context.t('Give the stream a name.', 'Donnez un nom au flux.');
    urlError = isStreamUrl(url)
      ? ''
      : context.t(
          'Enter a web address starting with http:// or https://.',
          'Entrez une adresse web commençant par http:// ou https://.',
        );
    siteError =
      !site.trim() || isStreamUrl(site)
        ? ''
        : context.t(
            'Enter a web address starting with http:// or https://, or leave it empty.',
            'Entrez une adresse web commençant par http:// ou https://, ou laissez vide.',
          );
    if (nameError || urlError || siteError) return;
    saving = true;
    saveError = (await onsave(name.trim(), url.trim(), site.trim())) ?? '';
    saving = false;
    if (!saveError) onclose();
  }
</script>

<Dialog
  title={stream
    ? context.t('Edit the stream', 'Modifier le flux')
    : context.t('Add a stream', 'Ajouter un flux')}
  {onclose}
>
  <form onsubmit={save} novalidate>
    <label class="ui-field">
      <span>{context.t('Name', 'Nom')}</span>
      <input
        class="ui-input"
        type="text"
        bind:value={name}
        bind:this={nameInput}
        placeholder={context.t('My radio', 'Ma radio')}
        oninput={() => (nameError = '')}
      />
    </label>
    {#if nameError}<p class="ui-field-error">{nameError}</p>{/if}

    <label class="ui-field">
      <span>URL</span>
      <input
        class="ui-input"
        type="url"
        bind:value={url}
        placeholder="https://example.com/stream"
        oninput={() => (urlError = '')}
      />
    </label>
    {#if urlError}<p class="ui-field-error">{urlError}</p>{/if}

    <label class="ui-field">
      <span>{context.t('Site (optional)', 'Site (facultatif)')}</span>
      <input
        class="ui-input"
        type="url"
        bind:value={site}
        placeholder="https://example.com"
        oninput={() => (siteError = '')}
      />
    </label>
    {#if siteError}<p class="ui-field-error">{siteError}</p>{/if}
    {#if saveError}<p class="ui-field-error">{saveError}</p>{/if}

    <div class="ui-actions">
      <button class="ui-btn" type="button" onclick={onclose}>
        {context.t('Cancel', 'Annuler')}
      </button>
      <button class="ui-btn primary" type="submit" disabled={saving}>
        {context.t('Save', 'Enregistrer')}
      </button>
    </div>
  </form>
</Dialog>
