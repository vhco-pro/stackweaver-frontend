<!-- Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details. -->
# Cloud service icons

The icons of the workspace Diagram tab. They are not covered by the license of this repository: each
one belongs to the provider that made it, and it is shown unmodified, next to the name of the resource
type, only to say which service a resource of that provider is.

| Folder | Source | Terms |
|--------|--------|-------|
| `aws` | [AWS Architecture Icons](https://aws.amazon.com/architecture/icons/) | "We allow customers and partners to use these toolkits and assets to create architecture diagrams." The page does not mention redistribution. |
| `azure` | [Azure architecture icons](https://learn.microsoft.com/en-us/azure/architecture/icons/) | "Microsoft permits the use of these icons in architectural diagrams, training materials, or documentation. You can copy, distribute, and display the icons only for the permitted use unless granted explicit permission by Microsoft." No cropping, flipping, rotating or changing of the shape. |
| `gcp` | [Google Cloud product icons](https://cloud.google.com/icons) | The icons "you need for your diagrams, technical documentation, and more". The page states no further terms. |

The files are copies of the ones in [stackgraph](https://github.com/vhco-pro/stackgraph)
(`pkg/icons`), limited to those its resource mappings name. Update them with
`go test ./internal/api/v2/handlers/terraform/workspacediagram -run TestIconFiles -update` in `backend/`;
the same test without `-update` fails when they differ. A provider whose folder is removed is drawn
with the generic icons, and nothing else has to change.
