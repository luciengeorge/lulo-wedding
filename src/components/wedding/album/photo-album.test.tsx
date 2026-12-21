import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { photos } from "./album-data";
import { PhotoAlbum } from "./photo-album";

it("includes each of the 50 prints once", () => {
  expect(photos).toHaveLength(50);
  expect(new Set(photos.map(({ id }) => id)).size).toBe(photos.length);
});

it("shows one continuous collage with a single caption", () => {
  render(<PhotoAlbum />);
  expect(screen.getAllByRole("heading")).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "A little bit of us", level: 2 })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "A little bit of us" })).toHaveAttribute("id", "album");
  const images = screen.getAllByRole("img");
  expect(images.map((img) => img.getAttribute("src"))).toEqual(
    photos.map((photo) => "/api/media/album/prints/" + photo.id + ".webp"),
  );
  for (const img of images) expect(img).toHaveAttribute("loading", "lazy");
  expect(screen.getAllByRole("button")).toHaveLength(photos.length);
  expect(images.at(-1)).toHaveAttribute("alt", "Lucien down on one knee on a hilltop");
});

it("opens a film frame, browses to the next print and closes without hiding prints", () => {
  const { container } = render(<PhotoAlbum />);
  const dialog = container.querySelector("dialog")!;
  dialog.showModal = vi.fn(() => {
    dialog.open = true;
  });
  expect(container.querySelector('img[src*="/full/"]')).toBeNull();
  fireEvent.click(screen.getByAltText("A spin on the dance floor"));
  expect(dialog.open).toBe(true);
  expect(within(dialog).getByRole("img")).toHaveAttribute("src", "/api/media/album/full/48.webp");
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  expect(within(dialog).getByRole("img")).toHaveAttribute("src", "/api/media/album/full/36.webp");
  fireEvent.touchStart(dialog, { touches: [{ clientX: 60, clientY: 100 }] });
  fireEvent.touchEnd(dialog, { changedTouches: [{ clientX: 190, clientY: 100 }] });
  expect(within(dialog).getByRole("img")).toHaveAttribute("src", "/api/media/album/full/48.webp");
  dialog.open = false;
  fireEvent(dialog, new Event("close"));
  expect(screen.getAllByRole("img")).toHaveLength(photos.length);
  expect(container.querySelector('img[src*="/full/"]')).toBeNull();
});

it("keeps the photo open on image clicks and dismisses it on a click outside", () => {
  const { container } = render(<PhotoAlbum />);
  const dialog = container.querySelector("dialog")!;
  dialog.showModal = () => {
    dialog.open = true;
  };
  const close = vi.fn(() => {
    dialog.open = false;
    fireEvent(dialog, new Event("close"));
  });
  dialog.close = close;
  fireEvent.click(screen.getByAltText(photos[0].alt));
  fireEvent.click(within(dialog).getByRole("img"));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(dialog);
  expect(close).toHaveBeenCalledOnce();
  expect(container.querySelector('img[src*="/full/"]')).toBeNull();
  expect(screen.getAllByRole("img")).toHaveLength(photos.length);
});
