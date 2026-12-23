from flask_login import current_user


def authenticated_email() -> str:
    return current_user.email
