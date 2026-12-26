# Provenance des icônes

Fluent UI System Icons (Microsoft, licence MIT : LICENSE.txt), paquet npm
`@fluentui/svg-icons` 1.1.348. Taille 16 (grille de 16 × 16, trait de 1 px,
celui de Segoe Fluent Icons), sinon 20 quand Fluent n'a pas de 16.

Pour ajouter une icône : copier son SVG (`<nom>_16_regular.svg`) depuis
https://github.com/microsoft/fluentui-system-icons, le renommer en kebab-case,
l'ajouter à cette liste, à `ICON_NAMES` (src/renderer/icons.ts) et à
`styles/icons.css`. `npm test` vérifie que les trois concordent.

`note-detach.svg` n'existe pas chez Fluent : il vient de la maquette de la note
rapide (PLU-134), au même trait.

| Fichier                      | Original                                |
| ---------------------------- | --------------------------------------- |
| `add.svg`                    | `add_16_regular.svg`                    |
| `alert.svg`                  | `alert_16_regular.svg`                  |
| `archive.svg`                | `archive_16_regular.svg`                |
| `arrow-clockwise.svg`        | `arrow_clockwise_16_regular.svg`        |
| `arrow-counterclockwise.svg` | `arrow_counterclockwise_16_regular.svg` |
| `arrow-download.svg`         | `arrow_download_16_regular.svg`         |
| `arrow-import.svg`           | `arrow_import_16_regular.svg`           |
| `arrow-left.svg`             | `arrow_left_16_regular.svg`             |
| `arrow-repeat-1.svg`         | `arrow_repeat_1_16_regular.svg`         |
| `arrow-repeat-all.svg`       | `arrow_repeat_all_16_regular.svg`       |
| `arrow-right.svg`            | `arrow_right_16_regular.svg`            |
| `arrow-shuffle.svg`          | `arrow_shuffle_16_regular.svg`          |
| `arrow-sort.svg`             | `arrow_sort_16_regular.svg`             |
| `arrow-swap.svg`             | `arrow_swap_16_regular.svg`             |
| `arrow-sync.svg`             | `arrow_sync_16_regular.svg`             |
| `arrow-undo.svg`             | `arrow_undo_16_regular.svg`             |
| `arrow-upload.svg`           | `arrow_upload_16_regular.svg`           |
| `braces.svg`                 | `braces_16_regular.svg`                 |
| `call-end.svg`               | `call_end_16_regular.svg`               |
| `chat.svg`                   | `chat_16_regular.svg`                   |
| `checkmark.svg`              | `checkmark_16_regular.svg`              |
| `chevron-down.svg`           | `chevron_down_16_regular.svg`           |
| `chevron-left.svg`           | `chevron_left_16_regular.svg`           |
| `chevron-right.svg`          | `chevron_right_16_regular.svg`          |
| `chevron-up.svg`             | `chevron_up_16_regular.svg`             |
| `circle.svg`                 | `circle_16_regular.svg`                 |
| `circle-filled.svg`          | `circle_16_filled.svg`                  |
| `clipboard-paste.svg`        | `clipboard_paste_16_regular.svg`        |
| `clock.svg`                  | `clock_16_regular.svg`                  |
| `color.svg`                  | `color_16_regular.svg`                  |
| `copy.svg`                   | `copy_16_regular.svg`                   |
| `cursor-click.svg`           | `cursor_click_20_regular.svg`           |
| `delete.svg`                 | `delete_16_regular.svg`                 |
| `dismiss.svg`                | `dismiss_16_regular.svg`                |
| `document.svg`               | `document_16_regular.svg`               |
| `document-arrow-right.svg`   | `document_arrow_right_16_regular.svg`   |
| `document-pdf.svg`           | `document_pdf_16_regular.svg`           |
| `edit.svg`                   | `edit_16_regular.svg`                   |
| `eraser.svg`                 | `eraser_20_regular.svg`                 |
| `eye.svg`                    | `eye_16_regular.svg`                    |
| `eye-off.svg`                | `eye_off_16_regular.svg`                |
| `folder.svg`                 | `folder_16_regular.svg`                 |
| `folder-add.svg`             | `folder_add_16_regular.svg`             |
| `folder-open.svg`            | `folder_open_16_regular.svg`            |
| `globe.svg`                  | `globe_16_regular.svg`                  |
| `grid.svg`                   | `grid_16_regular.svg`                   |
| `history.svg`                | `history_16_regular.svg`                |
| `image.svg`                  | `image_16_regular.svg`                  |
| `info.svg`                   | `info_16_regular.svg`                   |
| `key.svg`                    | `key_16_regular.svg`                    |
| `keyboard.svg`               | `keyboard_16_regular.svg`               |
| `laptop.svg`                 | `laptop_16_regular.svg`                 |
| `link.svg`                   | `link_16_regular.svg`                   |
| `location.svg`               | `location_16_regular.svg`               |
| `lock-closed.svg`            | `lock_closed_16_regular.svg`            |
| `lock-open.svg`              | `lock_open_16_regular.svg`              |
| `mail.svg`                   | `mail_16_regular.svg`                   |
| `mail-arrow-double-back.svg` | `mail_arrow_double_back_16_regular.svg` |
| `mail-arrow-forward.svg`     | `mail_arrow_forward_16_regular.svg`     |
| `mail-arrow-up.svg`          | `mail_arrow_up_16_regular.svg`          |
| `mail-read.svg`              | `mail_read_16_regular.svg`              |
| `mic.svg`                    | `mic_16_regular.svg`                    |
| `more-horizontal.svg`        | `more_horizontal_16_regular.svg`        |
| `music-note-2.svg`           | `music_note_2_16_regular.svg`           |
| `next.svg`                   | `next_16_regular.svg`                   |
| `note.svg`                   | `note_16_regular.svg`                   |
| `open.svg`                   | `open_16_regular.svg`                   |
| `paint-brush.svg`            | `paint_brush_16_regular.svg`            |
| `panel-left.svg`             | `panel_left_16_regular.svg`             |
| `pause.svg`                  | `pause_16_regular.svg`                  |
| `people.svg`                 | `people_16_regular.svg`                 |
| `person.svg`                 | `person_16_regular.svg`                 |
| `person-add.svg`             | `person_add_16_regular.svg`             |
| `person-prohibited.svg`      | `person_prohibited_16_regular.svg`      |
| `pin.svg`                    | `pin_16_regular.svg`                    |
| `pin-filled.svg`             | `pin_16_filled.svg`                     |
| `play.svg`                   | `play_16_regular.svg`                   |
| `previous.svg`               | `previous_16_regular.svg`               |
| `print.svg`                  | `print_16_regular.svg`                  |
| `puzzle-piece.svg`           | `puzzle_piece_16_regular.svg`           |
| `rename.svg`                 | `rename_16_regular.svg`                 |
| `save-edit.svg`              | `save_edit_20_regular.svg`              |
| `search.svg`                 | `search_16_regular.svg`                 |
| `settings.svg`               | `settings_16_regular.svg`               |
| `shield.svg`                 | `shield_16_regular.svg`                 |
| `shopping-bag.svg`           | `shopping_bag_16_regular.svg`           |
| `skip-back-10.svg`           | `skip_back_10_20_regular.svg`           |
| `skip-forward-30.svg`        | `skip_forward_30_20_regular.svg`        |
| `sparkle.svg`                | `sparkle_16_regular.svg`                |
| `speaker-1.svg`              | `speaker_1_16_regular.svg`              |
| `speaker-2.svg`              | `speaker_2_16_regular.svg`              |
| `speaker-mute.svg`           | `speaker_mute_16_regular.svg`           |
| `split-vertical.svg`         | `split_vertical_16_regular.svg`         |
| `square.svg`                 | `square_16_regular.svg`                 |
| `square-multiple.svg`        | `square_multiple_16_regular.svg`        |
| `star.svg`                   | `star_16_regular.svg`                   |
| `star-line-horizontal-3.svg` | `star_line_horizontal_3_16_regular.svg` |
| `subtract.svg`               | `subtract_16_regular.svg`               |
| `text-bullet-list-ltr.svg`   | `text_bullet_list_ltr_16_regular.svg`   |
| `timer.svg`                  | `timer_16_regular.svg`                  |
| `video.svg`                  | `video_16_regular.svg`                  |
| `warning.svg`                | `warning_16_regular.svg`                |
| `weather-moon.svg`           | `weather_moon_16_regular.svg`           |
| `weather-sunny.svg`          | `weather_sunny_16_regular.svg`          |
| `wifi-1.svg`                 | `wifi_1_20_regular.svg`                 |
| `window-console.svg`         | `window_console_20_regular.svg`         |
| `wrench-screwdriver.svg`     | `wrench_screwdriver_20_regular.svg`     |
| `zoom-fit.svg`               | `zoom_fit_16_regular.svg`               |
| `zoom-in.svg`                | `zoom_in_16_regular.svg`                |
| `zoom-out.svg`               | `zoom_out_16_regular.svg`               |
