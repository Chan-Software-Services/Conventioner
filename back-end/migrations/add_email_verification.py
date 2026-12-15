#!/usr/bin/env python3
"""
Migration script that repairs `email_verified` on existing users.

This script adds `email_verified` (default: False) to each user that lacks it, and nothing else.

Only a database whose accounts predate `email_verified` needs it: one created by `init_database.py` holds no
account from before the field, and every account made since carries it, so it has nothing for this script to add.

It once also added the seven old sign-in fields (`verification_token`, `verification_token_expires`,
`password_reset_token`, `password_reset_token_expires`, `otp`, `otp_expires`, `otp_attempts`). Nothing
reads them now and `migrate_retire_old_sign_in_fields.py` unsets them, so this script no longer
writes them back.

Usage:
    python migrations/add_email_verification.py
"""

import sys
import os

# Add parent directory to path to import modules
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db_config import get_database

def migrate_user_fields():
    """Add `email_verified` to existing users that lack it."""
    db = get_database()
    users_collection = db["users"]
    
    users = list(users_collection.find({}))
    migrated_count = 0
    
    print(f"Found {len(users)} users to migrate...")
    
    for user in users:
        user_id = user.get("_id")
        update_data = {"$set": {}}
        
        # Add the field if it doesn't exist
        if 'email_verified' not in user:
            update_data["$set"]["email_verified"] = False
        
        if update_data["$set"]:
            users_collection.update_one(
                {"_id": user_id},
                update_data
            )
            migrated_count += 1
            print(f"  ✓ Migrated user: {user.get('email', 'unknown')}")
    
    print(f"\n✅ Migrated {migrated_count} users")
    return migrated_count


def main():
    """Run the migration."""
    print("=" * 60)
    print("Starting email_verified migration...")
    print("=" * 60)
    
    try:
        migrated_count = migrate_user_fields()
        
        print("\n" + "=" * 60)
        print(f"Migration complete!")
        print(f"  - Users migrated: {migrated_count}")
        print("=" * 60)
        
    except Exception as e:
        print(f"\n❌ Migration failed: {str(e)}")
        import traceback
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
