"""Provision a local account without putting its password on the command line."""
import argparse
from getpass import getpass
from .auth import Accounts
from .core import AppError, Database


def main():
    parser = argparse.ArgumentParser(description="Create an Eventually. account")
    parser.add_argument("command", choices=["create-user"])
    parser.add_argument("usertag")
    parser.add_argument("--role", choices=["student","admin"], default="student")
    parser.add_argument("--name",required=True)
    parser.add_argument("--email",required=True)
    args = parser.parse_args()
    password = getpass("Choose a password (at least 10 characters): ")
    if password != getpass("Confirm password: "):
        parser.exit(1,"Passwords differ.\n")
    store = Database()
    store.initialize()
    try:
        with store.transaction(write=True) as db:
            Accounts(db).create(args.usertag,args.name,args.email,args.role,password)
    except AppError as exc:
        parser.exit(1,exc.message+"\n")
    print(f"Created {args.role} account {args.usertag}.")


if __name__ == "__main__":
    main()
