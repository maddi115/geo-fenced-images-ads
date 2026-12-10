// Step 3 · Say something: the comment, plus the picture for paid posts.
// A live preview shows on the map behind this panel.
import { Component, Show } from 'solid-js';
import { draft, message, postActions } from '../posts-store';
import { COMMENT_LIMIT } from '../../app/config';

export const StepSay: Component = () => {
  const count = () => draft.comment.length;
  const limit = () => COMMENT_LIMIT[draft.kind]; // free: 50, paid: 70
  return (
    <div class="flow-say">
      <label class="ui-label" for="flow-comment">Comment</label>
      <div class="flow-comment">
        <textarea
          id="flow-comment"
          class="ui-input"
          rows={3}
          maxlength={limit()}
          placeholder="What's happening here?"
          value={draft.comment}
          onInput={(e) => postActions.setComment(e.currentTarget.value)}
        />
        <span
          class={['flow-count', { warn: count() >= limit() - 15, danger: count() >= limit() - 4 }]}
        >
          {count()}/{limit()}
        </span>
      </div>

      <Show when={draft.kind !== 'pixel'}>
        <span class="ui-label">{draft.kind === 'icon' ? 'Icon image' : 'Zone image'}</span>
        <label class={['flow-photo', { has: !!draft.previewUrl }]}>
          <Show
            when={draft.previewUrl}
            fallback={
              <span class="flow-photo-empty">
                <span class="flow-photo-plus">＋</span>
                <span>Add a picture</span>
                <span class="ui-muted">PNG, JPG… saved as JPEG XL</span>
              </span>
            }
          >
            {(src) => (
              <>
                <img class="flow-photo-img" src={src()} alt="" />
                <span class="flow-photo-meta">
                  <span>Change picture</span>
                  <span class="ui-muted">
                    {Math.max(1, Math.round(draft.imageBytes / 1024))} KB · JPEG XL
                    <Show when={draft.originalBytes > draft.imageBytes}>
                      {` · ${Math.round((1 - draft.imageBytes / draft.originalBytes) * 100)}% smaller`}
                    </Show>
                  </span>
                </span>
              </>
            )}
          </Show>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              postActions.setImage(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </Show>

      <Show when={message()}>
        <div class="flow-message">{message()}</div>
      </Show>
    </div>
  );
};
