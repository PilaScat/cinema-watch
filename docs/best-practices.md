# Answers for the OpenSSF Best Practices badge

How the answers for [project 15670 on bestpractices.dev](https://www.bestpractices.dev/projects/15670) are kept.

They are in [.bestpractices.json](../.bestpractices.json), one status and one justification for each criterion of the passing and silver levels. The site reads the file from `main` and proposes the answers in its form, where the owner of the project checks and saves them.

1. When an answer stops being true, it is changed in the file, in the same pull request as the change that made it false.
2. After the merge, sign in to bestpractices.dev, open the project with Edit at the level to update, check what is proposed and save.

The list of the criteria, with those that need a link and those that accept N/A, is `criteria.yml` of the [best-practices-badge](https://github.com/coreinfrastructure/best-practices-badge) project. On 25/12/2026 there were 67 for passing and 54 for silver, 7 of them in both.

The passing level was reached on 19/10/2026. Silver stays incomplete by choice: the reason is in [MEMORY.md](MEMORY.md#tools).
