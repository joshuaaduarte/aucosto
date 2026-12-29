"use client";

import { useState } from "react";
import { Card } from "@/components/ui";
import { PICK_TITLE_MAX, PICK_TOPICS, cleanPickUrl, youtubeId, type PickTopic } from "@/lib/better-picks";
import { useSave } from "../../_components/use-save";
import { addPickAction, setPickStateAction } from "../actions";

/** Paste a link. A YouTube one names itself; anything else needs a name. */
export function AddPick() {
  const { busy, save } = useSave();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState<PickTopic>("other");
  const clean = cleanPickUrl(url);
  const isVideo = clean !== null && youtubeId(clean) !== null;
  return (
    <Card as="section">
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!clean) return;
          void save(
            () => addPickAction({ url, title, topic }),
            "Saved. It comes up first when you pause.",
            (saved) => setPickStateAction(saved.id, "hidden"),
          ).then((saved) => {
            if (!saved) return;
            setUrl("");
            setTitle("");
          });
        }}
      >
        <input
          className="field w-full"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Paste a link to save for later"
          aria-label="Link to a video or article"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          data-testid="pick-url"
        />
        {clean ? (
          <div className="flex flex-wrap gap-2">
            <input
              className="field min-w-[12rem] flex-1"
              value={title}
              maxLength={PICK_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={isVideo ? "Name (or leave it to YouTube)" : "What is it called?"}
              aria-label="Name"
              data-testid="pick-title"
            />
            <select className="field w-auto" value={topic} onChange={(event) => setTopic(event.target.value as PickTopic)} aria-label="Topic">
              {PICK_TOPICS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-ink shrink-0" disabled={busy || (!isVideo && !title.trim())}>
              Save
            </button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}
