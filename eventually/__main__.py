"""Manage roles for accounts stored in Supabase Auth."""
import argparse

from .supabase_backend import SupabaseDatabase


def main():
    parser = argparse.ArgumentParser(description="Manage Eventually. Supabase profiles")
    parser.add_argument("command", choices=["set-role"])
    parser.add_argument("email")
    parser.add_argument("--role", choices=["student", "admin"], required=True)
    args = parser.parse_args()

    store = SupabaseDatabase()
    store.initialize()
    with store.transaction(write=True) as db:
        row = db.execute(
            "UPDATE public.profiles p SET role=%s FROM auth.users u "
            "WHERE u.id=p.user_id AND lower(u.email)=lower(%s) RETURNING p.user_id",
            (args.role, args.email.strip()),
        ).fetchone()
    if not row:
        parser.exit(1, "No Supabase profile found for that email.\n")
    print(f"Set {args.email} to the {args.role} role.")


if __name__ == "__main__":
    main()
