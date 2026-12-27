# The components of version 1

Version 1 of the packages has a core set of 20 components. React and Flutter get them first. React Native and Compose get the same 20 components in a 1.x release. Flutter is the reference stack of the phone.

This list is a draft for the approval of the user. When the user approves it, each component gets a contract in this folder, in the build order below.

## How the 20 were selected

A component is in version 1 if all three rules apply:

1. A consumer uses it: the language site, the web apps of the products, or the Monorithm app on phones.
2. It is a base that other components or screens use.
3. The language gives its rules on a component page.

## The size classes

| Class | Meaning |
| --- | --- |
| S | One control with one state model |
| M | A keyboard model, many parts, or an overlay |
| L | Gestures, physics, or a scroll handoff |

## The list

| No. | Component | Class | Language page | Moments | Why in version 1 |
| --- | --- | --- | --- | --- | --- |
| 1 | Button | S | Buttons and toggles | `press` | The base action. Six variants and three sizes |
| 2 | Icon button | S | Buttons and toggles | `press` | The headers, the toolbars, and the cards use it |
| 3 | Segmented control | M | Buttons and toggles | `select` | Filters and views. The pill moves with `spring-control` |
| 4 | Chip | S | Buttons and toggles | `select` | Filters and quick choices on phones |
| 5 | Text field | M | Forms | `success`, `warning`, `error` | The base input: the label, the help text, the error, and the field types |
| 6 | Checkbox | S | Forms | `toggle` | Independent options. The mixed state of a parent checkbox |
| 7 | Radio group | S | Forms | `select` | One option from a list. Option cards are a variant |
| 8 | Switch | S | Forms | `toggle` | A change that applies immediately. The first component to build |
| 9 | Select | M | Forms | `open`, `select`, `close` | A short list of options. Phones use the picker of the system, if the toolkit of the app has one |
| 10 | Code entry | M | Forms | `success`, `error` | The sign-in with a one-time code |
| 11 | Alert and banner | S | Data display, and Accordion, banners, and notifications | `success`, `warning`, `error` | The status of a page or a form |
| 12 | Toast | M | Overlays | `notify`, `success`, `warning`, `error` | A short message after an action, with a queue |
| 13 | Progress and skeleton | S | Data display | None | The loading state of each component and screen |
| 14 | Avatar | S | Data display | None | The people of the product: profiles, comments, chats |
| 15 | Card | S | Data display | `press`, if the card is a link | The container of the screens on phones and on the web |
| 16 | Dialog | M | Overlays | `open`, `close` | A confirmation or a short task. It keeps the focus |
| 17 | Menu | M | Overlays | `open`, `select`, `close` | The actions of a row or a card. An action sheet on phones |
| 18 | Bottom sheet | L | Draggable bottom sheet | `drag-start`, `snap`, `open`, `close` | The overlay of phones. Snap points, velocity, and the scroll handoff |
| 19 | Tabs | M | Navigation | `select` | Views of one page. The indicator moves with `spring-control` |
| 20 | Tab bar | M | Navigation | `select` | The primary navigation of phones, with up to five destinations |

The 20 are 10 of class S, 9 of class M, and 1 of class L.

## The build order

1. Switch. It is the first component end to end. It includes the accessibility, the right-to-left layout, the two densities, the moments, and the tests. Its time sets the rate of the other components.
2. Button, Icon button, Checkbox, and Radio group. They make the base of the other controls.
3. Segmented control, Chip, Text field, Select, and Code entry.
4. Progress and skeleton, Alert and banner, Avatar, and Card.
5. Tabs and Tab bar.
6. Toast, Menu, and Dialog.
7. Bottom sheet. It is last, because it uses the springs, the velocity tracker, and the conformance vectors of the motion system.

## The components after the core set

The web package has more components, for the web apps of the products. Each one has a contract in this folder. The other packages get a component when a product uses it.

### Text and data

| Component | Class | Moments | Purpose |
| --- | --- | --- | --- |
| Text | S | `press` | Text gives the type scale and the text colors of the language to the words of an app: a heading, a text, and a link |
| Prose | S | None | Prose shows a long text with eight safe formats to readers, for example a description, a note, or an article |
| Badge | S | None | A badge gives the status of an item in one or two words, or the number of the items that wait |
| Key-value list | S | None | A key-value list shows the details of one record: a name and its value on each row |
| Identity line | S | `press` | An identity line shows a person or an organization: the avatar, the name, and the handle or a second text |
| List row | S | `press` | A list row shows one item that opens something: a page, a sheet, or a menu |
| Timeline | M | None | A timeline shows a status with steps, and the date of each step |
| Deadline notice | M | None | A deadline notice shows the time limit of an action: the end date and the time that remains |
| Empty state | S | None | An empty state tells why there is no content, and gives the next step |
| Data table | L | `select`, `toggle`, `open`, `close` | A data table shows records that the user compares, finds, sorts, and selects, for example orders, files, or appointments |
| Meter | S | None | A meter shows one measured value against a goal or a limit, for example the steps of the day or the used storage |
| Chart | L | `select`, `error` | A chart shows the shape of data: a change over time, a comparison of amounts, or the parts of totals |

### Fields and forms

| Component | Class | Moments | Purpose |
| --- | --- | --- | --- |
| Form | L | `success`, `error` | A form gets data from the user in one column of fields, helps the user to correct the errors, and gives the data to the app one time |
| Combobox | L | `open`, `select`, `close`, `error` | A combobox is a text field with a list of options |
| Multi-combobox | L | `open`, `select`, `close`, `error` | A multi-combobox is a combobox for more than one value |
| Date picker | L | `open`, `select`, `close`, `error` | A date picker is a field for one date |
| Date range picker | L | `open`, `select`, `close`, `error` | A date range picker is a field for a first day and a last day, for example to filter a table and its totals |
| Phone field | L | `open`, `select`, `close`, `error` | A phone field is a country selector with search, and an input for the national number |
| Locale picker | L | `select` | A locale picker has two different choices: the language of the text, and the region of the formats |
| Address field | L | `success`, `error` | An address field is a set of fields for one address |
| Option group | S | `select`, `error` | An option group selects one value from a few short options, each in a box, for example a size |
| Stepper | S | `select`, `error` | A stepper sets a small number, for example a quantity |
| Slider | M | `drag-start`, `snap` | A slider sets one value, or a range of two values, between a minimum and a maximum |
| File upload | L | `press`, `drag-start`, `select`, `snap`, `error`, `success` | A file upload adds photos, videos, and files to a form or a post |
| Rich text editor | L | `select`, `press`, `open`, `close`, `error` | A rich text editor is a field for a long text with formats, for example a description, a note, or an article |
| Composer | M | `send`, `error` | A composer takes a comment or a message and sends it |

### Navigation

| Component | Class | Moments | Purpose |
| --- | --- | --- | --- |
| App shell | L | None | An app shell is the frame of each screen: the app bar, the primary navigation, and the content |
| App bar | M | `press` | An app bar is the top of a screen |
| Sidebar | M | `select` | A sidebar is the primary navigation of the web shell, in a window of 1024 px or more |
| Navigation rail | M | `select` | A navigation rail is the primary navigation in a window of 768 to 1023 px |
| Breadcrumb | S | `press` | A breadcrumb shows the area and the page in the header of the web shell, and opens the levels above the page |
| Steps | S | None | Steps show the position in a flow |
| Pagination | M | `select` | Pagination moves through a long list: with pages from a width of 768 px, and with a Load more button below it |

### Overlays and actions

| Component | Class | Moments | Purpose |
| --- | --- | --- | --- |
| Tooltip | S | None | A tooltip names a control, or tells one more fact about it, near the control |
| Popover | M | `open`, `close` | A popover holds a small task near its trigger, without a change of the page |
| Accordion | M | `open`, `close` | An accordion holds long secondary content in sections |
| Action bar | S | None | An action bar puts the actions of a form, a page, or a panel in the correct order and at the correct place |
| Command menu | L | `open`, `select`, `close` | The command menu finds a page or an action with the keyboard |
| Notification list | M | `open`, `close`, `press`, `notify` | The notification list shows the changes that the user did not start, for example a new message or a shared file |

### Media

| Component | Class | Moments | Purpose |
| --- | --- | --- | --- |
| Image frame | S | None | An image frame shows one image at a fixed ratio |
| Gallery | L | `press`, `select`, `snap`, `open`, `close` | A gallery shows the photos of one item, one photo at a time |
| Video player | L | `press`, `toggle` | A video player plays one video on a page |
| Feed video | L | `press`, `toggle` | A feed video is one post of a vertical feed |
| Audio player | M | `press`, `select` | An audio player plays one sound item, for example a voice note or an audio file |
| Audio recorder | L | `press`, `threshold`, `send`, `error` | An audio recorder records a short sound item, for example a voice note, and gives it to the app |
| Document row | S | None | A document row shows one file in a list, for example a statement, an export, or a report |
| Document viewer | L | `open`, `close`, `press` | A document viewer shows the pages of one file, for example a statement, a contract, or a receipt |
