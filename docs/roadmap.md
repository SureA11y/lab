# Roadmap

What is planned and not built yet, with what each needs before it counts as
done. There are no dates.

## Run the lab on a server

Today the lab is made for one person on their own computer. Started with a
`HOST` that others can reach, it works, but with no login, and without the chat.
The aim is a lab that a team opens in the browser, with nothing to install.

It needs:

- **A login**, and who may see, run and delete what. Today whoever reaches the
  server can do everything.
- **Limits on what it opens.** The server opens any address it is given, those
  of its own network included.
- **Data that lasts**: reports, the queue's batches and what is saved, kept
  through restarts and updates, with a way to back them up.
- **Room for several people at once**: runs shared out fairly, and two people
  saving over the same entry.
- **The chat**: it uses the plan of whoever is signed in on the computer, which
  a shared server cannot do.
- **A package to deploy**, such as a container image with its own browser. There
  is none now: it is to be designed with the rest.
- **Tests on every change**, of the package as it is deployed: it builds, the
  app and the runner work in it, a scan gives the same result as outside it, and
  what is saved is still there after a restart.
