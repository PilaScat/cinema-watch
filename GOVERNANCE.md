# Governance

Who decides in cinema-watch, how, and what happens if the maintainer stops.

## Decisions

A change starts from an [issue](https://github.com/PilaScat/cinema-watch/issues) or from a pull request, and anyone can open one. The maintainer decides and writes the reason there. What counts:

- whether it is inside the [roadmap](docs/roadmap.md);
- how many more requests it makes to the sites of the cinemas, which are public but not made for this app;
- whether one person can look after it when those sites change.

The decisions that the code does not explain are in [docs/MEMORY.md](docs/MEMORY.md), those still open in [docs/backlog.md](docs/backlog.md).

## Roles

| Role | Who | Tasks |
|---|---|---|
| Maintainer | Filippo Scatigna ([PilaScat](https://github.com/PilaScat)) | Answers issues, reviews and merges pull requests, updates the dependencies, publishes the releases and the Unraid template, handles the [vulnerability reports](SECURITY.md) and the [code of conduct](CODE_OF_CONDUCT.md) |
| Contributor | Whoever opens an issue or a pull request | Follows [CONTRIBUTING.md](CONTRIBUTING.md) and the code of conduct |

Only the maintainer can write to the repository and publish the images.

## If the maintainer stops

Nobody else has access, so nobody could publish a release in their place.

- **An installed copy keeps working** until a circuit changes its site: it needs no server of the project. From then on the cinemas of that circuit can no longer be read, and the hunts say so.
- **Anyone can continue in a fork**: the license is MIT, and the code, the tests, the documents and the workflows that build the images are all here.
