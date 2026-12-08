---
name: day0-pack-reader
description: Reads the Day-0 sample pack file input.md and returns its items as structured output. Use when asked to read the Day-0 pack.
---

# Day-0 pack reader

A throwaway sample skill for Day-0 test 3. It proves that a skill loads from the pack directory.

1. Read `input.md` in the current working directory. Do not read any other file.
2. Every line of `input.md` that starts with `- ` is one item. Its title is the text after `- `, trimmed.
3. Return the structured output:
   - `skill_marker`: exactly `DAY0-5E2A97-C41B08`. This value appears only in this skill, so it proves the skill was loaded.
   - `item_count`: the number of items.
   - `items`: one object per item, in file order, each `{ "title": "<the item's title>" }`.

Do not add fields. Do not explain.
