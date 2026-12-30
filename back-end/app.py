from utils.env_file import load_env_file

load_env_file()

import api.users as UsersApi
import organizer_sessions as OrganizerSessions
import connected_apps.client_documents as ClientDocuments
import connected_apps.config as ConnectedAppsConfig
import connected_apps.store as ConnectedAppStore
import connected_apps.consent as ConnectedAppConsent
import connected_apps.in_process as ConnectedAppsInProcess
import connected_apps.tools as ConnectedAppTools
from connected_apps.routes import connected_apps_bp
import api.organizations as OrgsApi
import api.site_admin_organizations as SiteAdminOrganizations
import site_admin as SiteAdmin
import api.markets as MarketsApi
import api.layouts as LayoutsApi
import api.placements as PlacementsApi
import api.added_vendors as AddedVendorsApi
import api.vendor_info as VendorInfoApi
import api.payments as PaymentsApi
import api.vendor_export as VendorExportApi
import api.discord_connection as DiscordConnectionApi
import public_map as PublicMapApi
import csv_import as CsvImport
import csv_proposal as CsvProposal
import csv_start as CsvStart
import host_limits as HostLimits
import typesafe_client as TypeSafe
import market_stats as MarketStats
import api.attendance as AttendanceApi
import payments as Payments
import api.door as DoorApi
import api.vendor_check_in as VendorCheckInApi
import api.applications as ApplicationsApi
import api.applicant_auth as ApplicantAuthApi
import api.applicants as ApplicantsApi
import api.invitees as InviteesApi
import api.market_actions as Actions
import history as History
import approval_links as ApprovalLinks
import invitations as Invitations
import organization_people as OrganizationPeople
import review_team as ReviewTeam
import sign_in_limits
import usage_limits
from api.floorplans import floorplans_bp
from api.floorplans_placement import floorplans_placement_bp
from api.floorplans_templates import floorplans_templates_bp
from api.floorplans_save import floorplans_save_bp

from hashlib import sha512
from typing import Any, Dict, List, NamedTuple, Optional, Tuple
from flask import Flask, request, jsonify, make_response, Response, session
from flask_login import (
    LoginManager,
    current_user,
    login_required,
    login_user,
    logout_user,
    session_protected,
    user_loaded_from_cookie,
)
from flask_login.utils import _create_identifier as flask_logins_identifier
from flask_bcrypt import Bcrypt
from datatypes import ApplicationStatus, MarketPerson, MarketPhase, MarketRole, Organization
from assignment.utils import convert_keys_to_camel_case, convert_keys_to_snake_case
from market_documents import (
    MarketKeyMigrationError,
    assert_market_key_migration_recorded,
)
import db_config
import pymongo
from lookup_indexes import ensure_lookup_indexes
import market_deletion as MarketDeletion
from tombstone import live
from unique_indexes import UniqueIndexError
import os
import logging

from utils.captcha import (
    CaptchaNotConfiguredError,
    assert_captcha_configured,
)
from utils.cors import (
    AllowedOrigin,
    CorsConfigError,
    allowed_origins,
    describe_origins,
    install_cors,
)
from utils.deployment import (
    LocalSwitchOnDeployedHostError,
    assert_no_local_switch_on_deployed_host,
    deployed_host,
    insecure_local_dev,
)
from utils.email import (
    MailLinksNotConfiguredError,
    MailerNotConfiguredError,
    SenderNotConfiguredError,
    assert_mail_links_configured,
    assert_mailer_configured,
    assert_sender_configured,
)
from utils.proxy import (
    TrustedProxyConfigError,
    install_trusted_proxy_fix,
    trusted_proxy_hops,
)
from utils.request_origin import install_request_origin_check
from utils.security_headers import install_security_headers
from client_errors import BadRequestError, install_error_answers
import error_tracking as ErrorTracking
from utils.secret_key import (
    ORGANIZER_SESSIONS,
    SecretKeyNotConfiguredError,
    derived_key,
    signing_secret,
)
from utils.identity import authenticated_email
from utils.request_body import json_object, string_field
from utils.email_address import normalized_email
from utils.session_storage import (
    ON_DISK,
    SessionStorageNotConfiguredError,
    install_session_storage,
    session_backend,
    start_a_fresh_session,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
ErrorTracking.start()


def verify_market_key_migration() -> None:
    probe = db_config.get_migration_probe_database()
    try:
        assert_market_key_migration_recorded(probe)
    except MarketKeyMigrationError as e:
        logger.critical("%s", e)
        raise
    finally:
        probe.client.close()


verify_market_key_migration()


def verify_application_indexes() -> None:
    try:
        ApplicationsApi.ensure_application_indexes()
    except ApplicationsApi.ApplicationIndexError as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_application_indexes()


def verify_applicant_login_indexes() -> None:
    try:
        ApplicantAuthApi.ensure_applicant_login_indexes()
    except ApplicantAuthApi.ApplicantLoginIndexError as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_applicant_login_indexes()


def verify_user_indexes() -> None:
    try:
        UsersApi.ensure_user_indexes()
    except UsersApi.UserIndexError as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_user_indexes()


def verify_organizer_session_indexes() -> None:
    try:
        OrganizerSessions.ensure_organizer_session_indexes()
    except OrganizerSessions.OrganizerSessionIndexError as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_organizer_session_indexes()


def verify_connected_app_indexes() -> None:
    try:
        ClientDocuments.ensure_client_document_indexes()
        ConnectedAppConsent.ensure_connected_app_request_indexes()
        ConnectedAppStore.ensure_connected_app_store_indexes()
    except (ClientDocuments.ClientDocumentIndexError,
            ConnectedAppConsent.ConnectedAppRequestIndexError,
            ConnectedAppStore.ConnectedAppStoreIndexError) as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_connected_app_indexes()


def verify_attendance_indexes() -> None:
    try:
        AttendanceApi.ensure_attendance_indexes()
    except UniqueIndexError as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_attendance_indexes()


def verify_payment_indexes() -> None:
    try:
        Payments.ensure_payment_indexes()
    except UniqueIndexError as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_payment_indexes()


def verify_invitation_indexes() -> None:
    try:
        Invitations.ensure_invitation_indexes()
    except (UniqueIndexError, Invitations.InvitationIndexError) as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_invitation_indexes()


def verify_approval_link_indexes() -> None:
    try:
        ApprovalLinks.ensure_approval_link_indexes()
    except (UniqueIndexError, ApprovalLinks.ApprovalLinkIndexError) as e:
        logger.critical("Refusing to start: %s", e)
        raise


verify_approval_link_indexes()


def build_lookup_indexes() -> None:
    ensure_lookup_indexes()


build_lookup_indexes()


class PublicEndpointDefenseError(RuntimeError):
    pass


class PublicEndpointDefenses(NamedTuple):
    signing_secret: str
    origins: List[AllowedOrigin]
    session_backend: str
    trusted_proxy_hops: int


def check_public_endpoint_defenses() -> PublicEndpointDefenses:
    problems = []
    secret = ""
    origins: List[AllowedOrigin] = []
    sessions = ON_DISK
    hops = 0

    try:
        assert_no_local_switch_on_deployed_host()
    except LocalSwitchOnDeployedHostError as e:
        problems.append(str(e))

    try:
        assert_captcha_configured()
    except CaptchaNotConfiguredError as e:
        problems.append(str(e))

    try:
        assert_mailer_configured()
    except MailerNotConfiguredError as e:
        problems.append(str(e))

    try:
        assert_mail_links_configured()
    except MailLinksNotConfiguredError as e:
        problems.append(str(e))

    try:
        assert_sender_configured()
    except SenderNotConfiguredError as e:
        problems.append(str(e))

    try:
        secret = signing_secret()
    except SecretKeyNotConfiguredError as e:
        problems.append(str(e))

    try:
        origins = allowed_origins()
    except CorsConfigError as e:
        problems.append(str(e))

    try:
        sessions = session_backend()
    except SessionStorageNotConfiguredError as e:
        problems.append(str(e))

    try:
        hops = trusted_proxy_hops()
    except TrustedProxyConfigError as e:
        problems.append(str(e))

    try:
        ConnectedAppsConfig.assert_api_url_configured()
    except ConnectedAppsConfig.ConnectedAppsConfigError as e:
        problems.append(str(e))

    try:
        SiteAdmin.site_admin_emails()
    except SiteAdmin.SiteAdminConfigError as e:
        problems.append(str(e))

    if problems:
        message = "\n\n".join([
            f"Refusing to start: {len(problems)} of the things this app's public surface rests on "
            f"are not as a deployment needs them, and not one of them announces itself - each is a "
            f"defense that quietly stops defending, the mail without which no organizer account "
            f"can be reached, the store the session is kept in, the address a caller is taken to "
            f"be at, or a local-development switch left on where the platform says this is "
            f"deployed. All of them are named below. See the required production environment in "
            f"docs/RELEASING.md before promoting.",
            *problems,
        ])
        logger.critical("%s", message)
        raise PublicEndpointDefenseError(message)

    usage_limits.warn_when_off()
    return PublicEndpointDefenses(
        signing_secret=secret,
        origins=origins,
        session_backend=sessions,
        trusted_proxy_hops=hops,
    )


def configure_public_endpoint_defenses(
    flask_app: Flask, defenses: PublicEndpointDefenses,
) -> None:
    flask_app.config["SECRET_KEY"] = derived_key(defenses.signing_secret, ORGANIZER_SESSIONS)
    install_cors(flask_app, defenses.origins)
    install_request_origin_check(flask_app, defenses.origins)
    logger.info(
        "Allowing credentialed browser requests from: %s", describe_origins(defenses.origins),
    )
    install_trusted_proxy_fix(flask_app, defenses.trusted_proxy_hops)
    install_session_storage(flask_app, defenses.session_backend)


app = Flask(__name__)

app.config["SESSION_PERMANENT"] = False
app.config["PERMANENT_SESSION_LIFETIME"] = UsersApi.SIGN_IN_LIFETIME
app.config["SESSION_REFRESH_EACH_REQUEST"] = False
app.config["REMEMBER_COOKIE_NAME"] = UsersApi.REMEMBER_COOKIE
app.config["REMEMBER_COOKIE_PATH"] = "/"
app.config["REMEMBER_COOKIE_DURATION"] = UsersApi.REMEMBERED_SIGN_IN_LIFETIME
app.config["REMEMBER_COOKIE_REFRESH_EACH_REQUEST"] = False
app.config["SESSION_COOKIE_NAME"] = "session"
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SECURE"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["REMEMBER_COOKIE_SECURE"] = True
app.config["REMEMBER_COOKIE_SAMESITE"] = "Lax"
app.config["VENDOR_REMEMBER_COOKIE_SECURE"] = True
app.config["VENDOR_REMEMBER_COOKIE_SAMESITE"] = "None"
app.config["VENDOR_REMEMBER_COOKIE_HTTPONLY"] = True

configure_public_endpoint_defenses(app, check_public_endpoint_defenses())
install_error_answers(app)
ErrorTracking.install(app)
install_security_headers(app)

app.config["MAX_CONTENT_LENGTH"] = HostLimits.MAX_REQUEST_BODY_BYTES

bcrypt = Bcrypt(app)


def browser_identifier() -> str:
    return sha512(f"browser|{request.headers.get('User-Agent', '')}".encode()).hexdigest()


class RefusingLoginManager(LoginManager):
    def __init__(self) -> None:
        super().__init__()
        self._session_identifier_generator = browser_identifier

    def _session_protection_failed(self) -> bool:
        if app.config.get("SESSION_PROTECTION", self.session_protection) != "strong":
            return super()._session_protection_failed()
        if not session:
            return False
        held = session.get("_id")
        if held == self._session_identifier_generator():
            return False
        if held == flask_logins_identifier():
            session["_id"] = self._session_identifier_generator()
            return False
        session_protected.send(app)
        return True

    def _clear_cookie(self, response: Response) -> None:
        config = app.config
        response.delete_cookie(
            config["REMEMBER_COOKIE_NAME"], path=config["REMEMBER_COOKIE_PATH"],
            secure=config["REMEMBER_COOKIE_SECURE"], httponly=True,
            samesite=config["REMEMBER_COOKIE_SAMESITE"],
        )


login_manager = RefusingLoginManager()
login_manager.init_app(app)
login_manager.session_protection = "strong"


@user_loaded_from_cookie.connect_via(app)
def hold_a_restored_session_to_its_browser(_app: Flask, user: Any) -> None:
    restored = {key: session[key] for key in ("_user_id", "_fresh") if key in session}
    start_a_fresh_session()
    session.update(restored)
    session["_id"] = login_manager._session_identifier_generator()


app.register_blueprint(floorplans_bp, url_prefix="/floorplans")
app.register_blueprint(floorplans_placement_bp, url_prefix="/floorplans")
app.register_blueprint(floorplans_templates_bp, url_prefix="/floorplans")
app.register_blueprint(floorplans_save_bp, url_prefix="/floorplans")
app.register_blueprint(connected_apps_bp)
ConnectedAppsInProcess.bind(app)


HEALTH_CHECK_TIMEOUT_SECONDS = 5


@app.route('/healthz', methods=['GET'])
def healthz() -> Response:
    commit = os.environ.get("BUILD_COMMIT", "")
    commit = commit if commit.strip() else None
    seen = {"commit": commit, "deployed": deployed_host() is not None, "localDev": insecure_local_dev()}
    try:
        with pymongo.timeout(HEALTH_CHECK_TIMEOUT_SECONDS):
            MarketsApi.markets_collection.database.command("ping")
    except Exception:
        logger.exception("Health check: the database did not answer")
        return jsonify({"status": "unavailable", **seen}), 503
    return jsonify({"status": "ok", **seen}), 200


@login_manager.user_loader
def a_legacy_remembered_account(sign_in: str) -> Any:
    return UsersApi.signed_in_account(sign_in)


@login_manager.request_loader
def a_request_loader(flask_request) -> Any:
    connection = flask_request.environ.get(ConnectedAppsInProcess.CONNECTED_APP_KEY)
    if connection is None or flask_request.url_rule is None:
        return None
    if (flask_request.method, flask_request.url_rule.rule) not in ConnectedAppTools.the_routes_a_tool_may_ask():
        return None
    History.connected_app.set({
        "app": connection["client_name"], "connection": connection["connection_id"]})
    return UsersApi.get_user_by_id(connection["user_id"])


@app.route('/login', methods=['POST'])
def login() -> Response:
    return UsersApi.login(bcrypt, login_user)


@app.route('/logout', methods=['POST'])
@login_required
def logout() -> Response:
    return UsersApi.logout(logout_user)


@app.route('/logout-everywhere', methods=['POST'])
@login_required
def logout_everywhere() -> Response:
    return UsersApi.logout_everywhere(current_user, logout_user)


@app.route('/check-session', methods=['GET'])
@login_required
def check_session() -> Response:
    return UsersApi.check_session(current_user)


@app.route('/register', methods=['POST'])
def register() -> Response:
    return UsersApi.register_user_with_captcha(bcrypt)


@app.route('/verify-email', methods=['POST'])
def verify_email() -> Response:
    return UsersApi.verify_email()


@app.route('/resend-verification', methods=['POST'])
def resend_verification() -> Response:
    return UsersApi.resend_verification_email()


@app.route('/request-password-reset', methods=['POST'])
def request_password_reset() -> Response:
    return UsersApi.request_password_reset()


@app.route('/reset-password', methods=['POST'])
def reset_password() -> Response:
    return UsersApi.reset_password(bcrypt)


@app.route('/request-otp', methods=['POST'])
def request_otp() -> Response:
    return UsersApi.request_otp()


@app.route('/login-otp', methods=['POST'])
def login_otp() -> Response:
    return UsersApi.login_with_otp(login_user)


@app.route('/delete-user', methods=['POST'])
@login_required
def delete_user() -> Response:
    return UsersApi.delete_user(current_user.email)


@app.route('/organizations', methods=['GET'])
@login_required
def get_organizations() -> Response:
    organizations = OrgsApi.get_organizations_for_user(authenticated_email())
    return jsonify({"organizations": organizations}), 200


@app.route('/site-admin/organizations', methods=['GET'])
@login_required
def site_admin_organizations() -> Response:
    return jsonify({
        "organizations": SiteAdminOrganizations.list_organizations(authenticated_email())}), 200


@app.route('/site-admin/organizations/<org_id>/approval', methods=['PUT'])
@login_required
def approve_organization(org_id: str) -> Response:
    return jsonify(SiteAdminOrganizations.approve(authenticated_email(), org_id)), 200


@app.route('/site-admin/organizations/<org_id>/approval', methods=['DELETE'])
@login_required
def revoke_organization_approval(org_id: str) -> Response:
    return jsonify(SiteAdminOrganizations.revoke(authenticated_email(), org_id)), 200


@app.route('/site-admin/approval-links', methods=['POST'])
@login_required
def make_approval_link() -> Response:
    return jsonify({"link": ApprovalLinks.make(authenticated_email())}), 201


@app.route('/site-admin/approval-links', methods=['GET'])
@login_required
def list_approval_links() -> Response:
    return jsonify({"links": ApprovalLinks.list_waiting(authenticated_email())}), 200


@app.route('/site-admin/approval-links/<link_id>', methods=['DELETE'])
@login_required
def withdraw_approval_link(link_id: str) -> Response:
    ApprovalLinks.withdraw(authenticated_email(), link_id)
    return jsonify({"message": "Approval link withdrawn"}), 200


@app.route('/approval-links/read', methods=['POST'])
@login_required
def read_approval_link() -> Response:
    data = json_object(required=True)
    return jsonify(ApprovalLinks.read(string_field(data, 'token'), authenticated_email())), 200


@app.route('/approval-links/redeem', methods=['POST'])
@login_required
def redeem_approval_link() -> Response:
    data = json_object(required=True)
    return jsonify(ApprovalLinks.redeem(
        string_field(data, 'token'), authenticated_email(),
        organization_id=string_field(data, 'organizationId'),
        organization_name=string_field(data, 'organizationName'))), 200


@app.route('/organizations', methods=['POST'])
@login_required
def create_organization() -> Response:
    data = json_object(required=True)

    name = (string_field(data, 'name') or '').strip()
    if not name:
        return jsonify({"error": "Organization name required"}), 400

    org_id = OrgsApi.create_organization(authenticated_email(), name)
    return jsonify({
        "message": "Organization created successfully",
        "organization_id": org_id
    }), 201


@app.route('/organizations/<org_id>', methods=['GET'])
@login_required
def get_organization(org_id: str) -> Response:
    return jsonify({"organization": OrgsApi.read_organization(org_id, authenticated_email())}), 200


@app.route('/organizations/<org_id>', methods=['PUT'])
@login_required
def update_organization(org_id: str) -> Response:
    data = json_object(required=True)

    name = (string_field(data, 'name') or '').strip()
    if not name:
        return jsonify({"error": "Organization name required"}), 400

    result = OrgsApi.update_organization(org_id, authenticated_email(), name)
    return jsonify({
        "message": "Organization updated successfully",
        "modified_count": result.modified_count
    }), 200


@app.route('/organizations/<org_id>/look', methods=['PUT'])
@login_required
def set_organization_look(org_id: str) -> Response:
    result, status_code = OrgsApi.set_look(org_id, authenticated_email(), request)
    return answered(result, status_code)


@app.route('/organizations/<org_id>/look/logo', methods=['GET'])
@login_required
def get_organization_logo(org_id: str) -> Response:
    return OrgsApi.read_look_logo(org_id, authenticated_email(), request)


@app.route('/organizations/<org_id>/history', methods=['GET'])
@login_required
def get_organization_history(org_id: str) -> Response:
    return jsonify(OrgsApi.get_history(org_id, authenticated_email(), request.args.get("before"))), 200


@app.route('/organizations/<org_id>/default-permissions/<action_id>', methods=['PUT'])
@login_required
def set_organization_default_permission(org_id: str, action_id: str) -> Response:
    data = json_object(required=False)
    table = OrgsApi.set_default_permission(org_id, action_id, data.get("role"), authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/organizations/<org_id>/default-permissions/<action_id>', methods=['DELETE'])
@login_required
def reset_organization_default_permission(org_id: str, action_id: str) -> Response:
    table = OrgsApi.reset_default_permission(org_id, action_id, authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/organizations/<org_id>/default-permissions', methods=['DELETE'])
@login_required
def reset_organization_default_permissions(org_id: str) -> Response:
    table = OrgsApi.reset_default_permissions(org_id, authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/organizations/<org_id>/default-permission-history', methods=['GET'])
@login_required
def get_organization_default_permission_history(org_id: str) -> Response:
    entries = OrgsApi.get_default_permission_history(org_id, authenticated_email())
    return jsonify({"entries": entries}), 200


@app.route('/organizations/<org_id>/deletion-preview', methods=['GET'])
@login_required
def organization_deletion_preview(org_id: str) -> Response:
    preview = OrgsApi.organization_deletion_preview(org_id, authenticated_email())
    return jsonify(convert_keys_to_camel_case(preview)), 200


@app.route('/organizations/<org_id>', methods=['DELETE'])
@login_required
def delete_organization(org_id: str) -> Response:
    result = OrgsApi.delete_organization(org_id, authenticated_email())
    if result.deleted_count == 0:
        return jsonify({"error": "Organization not found"}), 404
    return jsonify({"message": "Organization deleted successfully"}), 200


@app.route('/organizations/<org_id>/users/<user_id>', methods=['DELETE'])
@login_required
def remove_org_user(org_id: str, user_id: str) -> Response:
    OrgsApi.remove_org_user(org_id, user_id, authenticated_email())
    return jsonify({"message": "User removed successfully"}), 200


@app.route('/organizations/<org_id>/users/<user_id>', methods=['PUT'])
@login_required
def change_org_place(org_id: str, user_id: str) -> Response:
    data = json_object(required=True)
    OrgsApi.change_org_place(org_id, user_id, string_field(data, 'place'), authenticated_email())
    return jsonify({"message": "Place changed"}), 200


@app.route('/organizations/<org_id>/transfer', methods=['POST'])
@login_required
def transfer_org_ownership(org_id: str) -> Response:
    data = json_object(required=True)

    new_owner_email = string_field(data, 'new_owner_email')
    if not new_owner_email:
        return jsonify({"error": "new_owner_email required"}), 400

    OrgsApi.transfer_org_ownership(org_id, authenticated_email(), new_owner_email)
    return jsonify({"message": "Ownership transferred successfully"}), 200


def _named_market_role(name: str) -> Optional[MarketRole]:
    return next((role for role in MarketRole if role.value == name.lower()), None)


EMAIL_AND_ROLE_REQUIRED = "email and role required"
TYPE_AN_ADDRESS = "Type an email address, such as name@example.com."
OWNER_ONLY_BY_TRANSFER = "A market's Owner changes only when ownership is transferred."


def _an_address(address: str) -> bool:
    return "@" in address and "." in address.split("@")[1]


@app.route('/markets/<market_id>/invitations', methods=['POST'])
@login_required
def invite_to_market(market_id: str) -> Response:
    data = json_object(required=True)

    email = string_field(data, 'email')
    role_str = string_field(data, 'role')
    if not email or not role_str:
        return jsonify({"error": EMAIL_AND_ROLE_REQUIRED}), 400
    address = normalized_email(email)
    if not _an_address(address):
        return jsonify({"error": TYPE_AN_ADDRESS}), 400

    role = _named_market_role(role_str)
    if role is None:
        return jsonify({"error": f"Invalid role: {role_str}"}), 400
    if role is MarketRole.OWNER:
        return jsonify({"error": OWNER_ONLY_BY_TRANSFER}), 400

    try:
        invitation, emailed = MarketsApi.invite_to_market(
            market_id, address, role, authenticated_email())
    except Invitations.TooManyInvitations as refused:
        return sign_in_limits.too_many(refused.retry_after, Invitations.TOO_MANY, key="error")
    return jsonify({"invitation": invitation, "emailed": emailed}), 200


@app.route('/markets/<market_id>/invitations', methods=['GET'])
@login_required
def get_market_invitations(market_id: str) -> Response:
    return jsonify({
        "invitations": MarketsApi.market_invitations(market_id, authenticated_email()),
    }), 200


@app.route('/markets/<market_id>/invitations/<invitation_id>', methods=['DELETE'])
@login_required
def withdraw_market_invitation(market_id: str, invitation_id: str) -> Response:
    MarketsApi.withdraw_market_invitation(
        market_id, invitation_id, request.args.get("sentAt"), authenticated_email())
    return jsonify({"message": "Invitation withdrawn"}), 200


EMAIL_AND_PLACE_REQUIRED = "email and place required"


@app.route('/organizations/<org_id>/invitations', methods=['POST'])
@login_required
def invite_to_organization(org_id: str) -> Response:
    data = json_object(required=True)

    email = string_field(data, 'email')
    place = string_field(data, 'place')
    if not email or not place:
        return jsonify({"error": EMAIL_AND_PLACE_REQUIRED}), 400
    address = normalized_email(email)
    if not _an_address(address):
        return jsonify({"error": TYPE_AN_ADDRESS}), 400
    if place not in OrganizationPeople.INVITED_TO:
        return jsonify({"error": OrganizationPeople.NOT_A_PLACE}), 400

    try:
        invitation, emailed = OrgsApi.invite_to_organization(
            org_id, address, place, authenticated_email())
    except Invitations.TooManyInvitations as refused:
        return sign_in_limits.too_many(refused.retry_after, Invitations.TOO_MANY, key="error")
    return jsonify({"invitation": invitation, "emailed": emailed}), 200


@app.route('/organizations/<org_id>/invitations', methods=['GET'])
@login_required
def get_organization_invitations(org_id: str) -> Response:
    return jsonify({
        "invitations": OrgsApi.organization_invitations(org_id, authenticated_email()),
    }), 200


@app.route('/organizations/<org_id>/invitations/<invitation_id>', methods=['DELETE'])
@login_required
def withdraw_organization_invitation(org_id: str, invitation_id: str) -> Response:
    OrgsApi.withdraw_organization_invitation(
        org_id, invitation_id, request.args.get("sentAt"), authenticated_email())
    return jsonify({"message": "Invitation withdrawn"}), 200


@app.route('/invitations', methods=['GET'])
@login_required
def get_my_invitations() -> Response:
    return jsonify({"invitations": InviteesApi.waiting(authenticated_email())}), 200


@app.route('/invitations/<invitation_id>/accept', methods=['POST'])
@login_required
def accept_invitation(invitation_id: str) -> Response:
    return jsonify({"accepted": InviteesApi.accept(invitation_id, authenticated_email())}), 200


@app.route('/invitations/<invitation_id>/decline', methods=['POST'])
@login_required
def decline_invitation(invitation_id: str) -> Response:
    InviteesApi.decline(invitation_id, request.args.get("sentAt"), authenticated_email())
    return jsonify({"message": "Invitation declined"}), 200


@app.route('/markets/<market_id>/roles/<user_id>', methods=['DELETE'])
@login_required
def remove_market_role(market_id: str, user_id: str) -> Response:
    MarketsApi.remove_market_role(market_id, user_id, authenticated_email())
    return jsonify({"message": "Role removed successfully"}), 200


@app.route('/markets/<market_id>/roles/<user_id>', methods=['PUT'])
@login_required
def update_market_role(market_id: str, user_id: str) -> Response:
    data = json_object(required=True)

    role_str = string_field(data, 'role')
    if not role_str:
        return jsonify({"error": "role required"}), 400

    role = _named_market_role(role_str)
    if role is None:
        return jsonify({"error": f"Invalid role: {role_str}"}), 400

    if not MarketsApi.update_market_role(market_id, user_id, role, authenticated_email()):
        return jsonify({"error": "Failed to update role"}), 400
    return jsonify({"message": "Role updated successfully"}), 200


CHOOSE_WHO_TO_TRANSFER_TO = "Choose who to transfer ownership to."


@app.route('/markets/<market_id>/hand-on', methods=['POST'])
@login_required
def hand_on_market(market_id: str) -> Response:
    user_id = string_field(json_object(required=False), 'userId')
    if not user_id:
        return jsonify({"error": CHOOSE_WHO_TO_TRANSFER_TO}), 400
    requester = authenticated_email()
    MarketsApi.hand_on_market(market_id, user_id, requester)
    return jsonify({"market": MarketsApi.get_market_for_user(requester, market_id)}), 200


@app.route('/markets/<market_id>', methods=['GET'])
@login_required
def get_market(market_id: str) -> Response:
    user_email = authenticated_email()

    user = UsersApi.get_user(user_email)
    if not user:
        return jsonify({"error": "User not found"}), 404

    market = MarketsApi.get_market_for_user(user_email, market_id)
    if market:
        return jsonify({"market": market}), 200
    return jsonify({"error": MarketsApi.MARKET_NOT_READABLE}), 404


@app.route('/markets/<market_id>/organization-logo', methods=['GET'])
@login_required
def get_market_organization_logo(market_id: str) -> Response:
    return MarketsApi.read_market_logo(market_id, authenticated_email(), request)


@app.route('/markets', methods=['GET'])
@login_required
def get_markets_by_owner_email() -> Response:
    user_email = authenticated_email()

    user = UsersApi.get_user(user_email)
    if not user:
        return jsonify({"error": "User not found"}), 404

    markets = MarketsApi.get_markets_for_user(user_email)
    return jsonify({"markets": markets}), 200


@app.route('/markets', methods=['POST'])
@login_required
def create_market() -> Response:
    data = json_object(required=True)

    owner_email = authenticated_email()
    owner = UsersApi.get_user(owner_email)
    if not owner:
        return jsonify({"error": "Owner not found"}), 404

    market_id = MarketsApi.create_owned_market(owner, convert_keys_to_snake_case(data))

    return jsonify({
        "message": "Market created successfully",
        "market_id": market_id
    }), 201


@app.route('/markets/<market_id>/name', methods=['PUT'])
@login_required
def rename_market(market_id: str) -> Response:
    data = json_object(required=False)
    MarketsApi.rename_market(market_id, string_field(data, "name") or "", authenticated_email())
    return jsonify({"message": "Market renamed"}), 200


@app.route('/markets/<market_id>/plan', methods=['PUT'])
@login_required
def save_plan(market_id: str) -> Response:
    data = json_object(required=True)
    revision = MarketsApi.save_plan(market_id, data, authenticated_email())
    return jsonify({"message": "Plan saved", "planRevision": revision}), 200


@app.route('/markets/<market_id>/table-types', methods=['PUT'])
@login_required
def save_table_types(market_id: str) -> Response:
    data = json_object(required=False)
    table_types = LayoutsApi.save_table_types(market_id, data, authenticated_email())
    return jsonify({"tableTypes": table_types}), 200


@app.route('/markets/<market_id>/discord/authorization', methods=['POST'])
@login_required
def start_discord_connection(market_id: str) -> Response:
    return jsonify(DiscordConnectionApi.start(market_id, authenticated_email())), 200


@app.route('/markets/<market_id>/discord/connection', methods=['POST'])
@login_required
def connect_discord(market_id: str) -> Response:
    data = json_object(required=True)
    DiscordConnectionApi.connect(
        market_id, string_field(data, "code"), string_field(data, "state"), authenticated_email())
    return jsonify({"marketId": market_id}), 200


@app.route('/markets/<market_id>/discord/connection', methods=['DELETE'])
@login_required
def disconnect_discord(market_id: str) -> Response:
    DiscordConnectionApi.disconnect(market_id, authenticated_email())
    return jsonify({"message": "Disconnected"}), 200


@app.route('/markets/<market_id>/discord', methods=['PUT'])
@login_required
def save_discord(market_id: str) -> Response:
    DiscordConnectionApi.save(market_id, json_object(required=True), authenticated_email())
    return jsonify({"message": "Saved"}), 200


@app.route('/markets/<market_id>/discord/roles', methods=['GET'])
@login_required
def discord_roles(market_id: str) -> Response:
    return jsonify({"roles": DiscordConnectionApi.roles(market_id, authenticated_email())}), 200


@app.route('/markets/<market_id>/discord/check', methods=['POST'])
@login_required
def check_discord(market_id: str) -> Response:
    return jsonify(DiscordConnectionApi.check(market_id, authenticated_email())), 200


@app.route('/markets/<market_id>/discord/role-run', methods=['POST'])
@login_required
def give_discord_roles(market_id: str) -> Response:
    return jsonify(DiscordConnectionApi.give_roles(market_id, authenticated_email())), 200


@app.route('/markets/<market_id>/discord/possible-matches/<application_id>/declined',
           methods=['POST'])
@login_required
def decline_discord_match(market_id: str, application_id: str) -> Response:
    DiscordConnectionApi.decline_match(
        market_id, application_id, json_object(required=True), authenticated_email())
    return jsonify({"message": "Declined"}), 200


@app.route('/markets/<market_id>/public-map', methods=['PUT'])
@login_required
def save_public_map(market_id: str) -> Response:
    return jsonify(PublicMapApi.save_settings(
        market_id, json_object(required=True), authenticated_email())), 200


@app.route('/markets/<market_id>/vendor-notes', methods=['GET'])
@login_required
def get_vendor_notes(market_id: str) -> Response:
    return jsonify({"notes": MarketsApi.get_vendor_notes(market_id, authenticated_email())}), 200


@app.route('/markets/<market_id>/vendor-notes/<path:vendor_email>', methods=['PUT'])
@login_required
def save_vendor_note(market_id: str, vendor_email: str) -> Response:
    data = json_object(required=False)
    if not isinstance(data.get("note"), str):
        return jsonify({"error": "note is required"}), 400
    edited_from = string_field(data, "editedFrom")
    if edited_from is None and data.get("editedFrom") is not None:
        return jsonify({"error": "editedFrom must be text"}), 400
    MarketsApi.save_vendor_note(
        market_id, vendor_email, data["note"], authenticated_email(), edited_from)
    return jsonify({"message": "Note saved"}), 200


@app.route('/markets/<market_id>/vendor-notes/<path:vendor_email>/request-handled', methods=['PUT'])
@login_required
def mark_vendor_request_handled(market_id: str, vendor_email: str) -> Response:
    data = json_object(required=False)
    if not isinstance(data.get("handled"), bool):
        return jsonify({"error": "handled is required"}), 400
    MarketsApi.mark_vendor_request_handled(
        market_id, vendor_email, data["handled"], authenticated_email())
    return jsonify({"message": "Saved"}), 200


@app.route('/markets/<market_id>/payments', methods=['GET'])
@login_required
def get_market_payments(market_id: str) -> Response:
    return jsonify(PaymentsApi.market_payments(market_id, authenticated_email())), 200


@app.route('/markets/<market_id>/payments/<path:vendor_email>', methods=['GET'])
@login_required
def get_vendor_account(market_id: str, vendor_email: str) -> Response:
    return jsonify(PaymentsApi.vendor_account(market_id, vendor_email, authenticated_email())), 200


@app.route('/markets/<market_id>/payments/<path:vendor_email>', methods=['POST'])
@login_required
def record_payment(market_id: str, vendor_email: str) -> Response:
    data = json_object(required=True)
    return jsonify(PaymentsApi.record_payment(
        market_id, vendor_email, data, authenticated_email())), 200


@app.route('/markets/<market_id>/payments/<path:vendor_email>/refunds', methods=['POST'])
@login_required
def record_refund(market_id: str, vendor_email: str) -> Response:
    data = json_object(required=True)
    return jsonify(PaymentsApi.record_refund(
        market_id, vendor_email, data, authenticated_email())), 200


@app.route('/markets/<market_id>/payments/<path:vendor_email>/owed/<date>', methods=['PUT'])
@login_required
def set_amount_owed(market_id: str, vendor_email: str, date: str) -> Response:
    data = json_object(required=True)
    return jsonify(PaymentsApi.set_amount_owed(
        market_id, vendor_email, date, data, authenticated_email())), 200


@app.route('/markets/<market_id>/payments/<path:vendor_email>/owed/<date>', methods=['DELETE'])
@login_required
def use_calculated_price(market_id: str, vendor_email: str, date: str) -> Response:
    return jsonify(PaymentsApi.use_calculated_price(
        market_id, vendor_email, date, authenticated_email())), 200


@app.route('/markets/<market_id>/payment-entries/<payment_id>', methods=['PUT'])
@login_required
def edit_payment(market_id: str, payment_id: str) -> Response:
    data = json_object(required=True)
    return jsonify(PaymentsApi.edit_payment(
        market_id, payment_id, data, authenticated_email())), 200


@app.route('/markets/<market_id>/payment-entries/<payment_id>', methods=['DELETE'])
@login_required
def remove_payment(market_id: str, payment_id: str) -> Response:
    return jsonify(PaymentsApi.remove_payment(market_id, payment_id, authenticated_email())), 200


@app.route('/markets/<market_id>/review-highlights', methods=['PUT'])
@login_required
def save_review_highlights(market_id: str) -> Response:
    data = json_object(required=False)
    keys = data.get("keys")
    if not isinstance(keys, list) or not all(isinstance(key, str) for key in keys):
        return jsonify({"error": "keys is required"}), 400
    nothing_leads = data.get("nothingLeadsTheCard", False)
    if not isinstance(nothing_leads, bool):
        return jsonify({"error": "nothingLeadsTheCard is true or false."}), 400

    stored = MarketsApi.save_review_highlights(
        market_id, keys, authenticated_email(), nothing_leads_the_card=nothing_leads)
    return jsonify(stored), 200


@app.route('/markets/<market_id>/permissions/<action_id>', methods=['PUT'])
@login_required
def set_market_permission(market_id: str, action_id: str) -> Response:
    data = json_object(required=False)
    table = MarketsApi.set_permission(market_id, action_id, data.get("role"), authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/markets/<market_id>/permissions/<action_id>', methods=['DELETE'])
@login_required
def reset_market_permission(market_id: str, action_id: str) -> Response:
    table = MarketsApi.reset_permission(market_id, action_id, authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/markets/<market_id>/permissions', methods=['DELETE'])
@login_required
def reset_market_permissions(market_id: str) -> Response:
    table = MarketsApi.reset_permissions(market_id, authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/markets/<market_id>/permissions/organization-default', methods=['POST'])
@login_required
def copy_market_organization_default(market_id: str) -> Response:
    table = MarketsApi.copy_organization_default(market_id, authenticated_email())
    return jsonify({"permissionTable": table}), 200


@app.route('/markets/<market_id>/permission-history', methods=['GET'])
@login_required
def get_market_permission_history(market_id: str) -> Response:
    entries = MarketsApi.get_permission_history(market_id, authenticated_email())
    return jsonify({"entries": entries}), 200


@app.route('/markets/<market_id>/rejection-rules', methods=['PUT'])
@login_required
def save_rejection_rules(market_id: str) -> Response:
    data = json_object(required=False)
    if "rules" not in data:
        return jsonify({"error": "rules is required"}), 400
    no_rejections = data.get("noAutomaticRejections", False)
    if not isinstance(no_rejections, bool):
        return jsonify({"error": "noAutomaticRejections is true or false."}), 400
    stored = MarketsApi.save_rejection_rules(
        market_id, data["rules"], authenticated_email(), no_automatic_rejections=no_rejections)
    return jsonify(stored), 200


@app.route('/markets/<market_id>/reviewers', methods=['PUT'])
@login_required
def choose_reviewers(market_id: str) -> Response:
    data = json_object(required=False)
    if "reviewers" not in data:
        return jsonify({"error": "reviewers is required"}), 400
    return jsonify(MarketsApi.choose_reviewers(
        market_id, data["reviewers"], authenticated_email())), 200


@app.route('/markets/<market_id>/application-form', methods=['PUT'])
@login_required
def save_application_form(market_id: str) -> Response:
    data = json_object(required=True)

    requesting_user = authenticated_email()

    user = UsersApi.get_user(requesting_user)
    if not user:
        return jsonify({"error": "User not found"}), 404

    data = convert_keys_to_snake_case(data)
    result = MarketsApi.save_application_form(market_id, data, requesting_user)

    return jsonify({"message": "Application form saved successfully", **result}), 200


@app.route('/markets/<market_id>/application-form', methods=['GET'])
@login_required
def get_application_form(market_id: str) -> Response:
    requesting_user = authenticated_email()

    user = UsersApi.get_user(requesting_user)
    if not user:
        return jsonify({"error": "User not found"}), 404

    return jsonify(MarketsApi.get_application_form(market_id, requesting_user)), 200


@app.route('/markets/<market_id>', methods=['DELETE'])
@login_required
def delete_market(market_id: str) -> Response:
    result = MarketsApi.delete_market(market_id, authenticated_email())
    if result.deleted_count > 0:
        return jsonify({"message": "Market deleted successfully"}), 200
    return jsonify({"error": "Market not found"}), 404


def _named_phase(name: Any) -> Optional[MarketPhase]:
    return next((phase for phase in MarketPhase if phase.value == name), None)


@app.route('/markets/<market_id>/transition', methods=['POST'])
@login_required
def transition_market(market_id: str) -> Response:
    data = json_object(required=True)

    data = convert_keys_to_snake_case(data)
    to_phase_raw = data.get("to_phase")
    if not to_phase_raw:
        return jsonify({"error": "to_phase is required"}), 400

    to_phase = _named_phase(to_phase_raw)
    if to_phase is None:
        valid = [p.value for p in MarketPhase]
        return jsonify({
            "error": f"Unknown phase: '{to_phase_raw}'. Valid phases: {', '.join(valid)}"
        }), 400

    user_email = authenticated_email()

    if not UsersApi.get_user(user_email):
        return jsonify({"error": "User not found"}), 404

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400

    market = context.market

    asked = Actions.ask(Actions.MOVE_PHASE, user_email, market, context.organization)
    if asked.refused:
        return jsonify({"error": asked.refused}), 403

    from_phase = market.phase.value
    blockers = MarketsApi.take_move(context, to_phase.value, asked)
    if blockers:
        return jsonify(convert_keys_to_camel_case({
            "error": "preconditions_not_met",
            "current_phase": from_phase,
            "target_phase": to_phase.value,
            "blockers": [b.payload() for b in blockers],
        })), 409

    return jsonify({"phase": to_phase.value}), 200


@app.route('/markets/<market_id>/pending-offers-count', methods=['GET'])
@login_required
def pending_offers_count(market_id: str) -> Response:
    user_email = authenticated_email()

    if not UsersApi.get_user(user_email):
        return jsonify({"error": "User not found"}), 404

    context = MarketsApi.load_market_context(market_id)
    if context is None or context.market is None:
        return jsonify({"error": "Market not found"}), 404

    refused = Actions.refusal(Actions.READ, user_email, context.market, context.organization)
    if refused:
        return jsonify({"error": refused}), 403

    count = ApplicationsApi.count_applications_with_status(
        market_id, ApplicationStatus.ASSIGNMENT_SENT.value,
    )

    return jsonify({"count": count}), 200


def answered(result: Any, status_code: int) -> Tuple[Response, int]:
    return (result if isinstance(result, Response) else jsonify(result)), status_code


@app.route('/markets/<market_id>/assignment', methods=['GET'])
@login_required
def get_assigned_market(market_id: str) -> Response:
    result, status_code = MarketsApi.get_assigned_market(market_id, authenticated_email())
    return answered(result, status_code)


@app.route('/markets/<market_id>/assignment', methods=['POST'])
@login_required
def run_assignment(market_id: str) -> Response:
    result, status_code = PlacementsApi.run_assignment(market_id, authenticated_email())
    return answered(result, status_code)


@app.route('/markets/<market_id>/vendors', methods=['POST'])
@login_required
def add_vendor(market_id: str) -> Response:
    data = json_object(required=True)
    requesting_user = authenticated_email()
    user = UsersApi.get_user(requesting_user)
    adder = MarketPerson(user_id=user.id if user else None, email=requesting_user)
    result, status_code = AddedVendorsApi.add_vendor(market_id, data, adder)
    return jsonify(result), status_code


@app.route('/markets/<market_id>/placements', methods=['PUT'])
@login_required
def write_placement(market_id: str) -> Response:
    data = json_object(required=True)

    result, status_code = PlacementsApi.write_placement(
        market_id, convert_keys_to_snake_case(data), authenticated_email()
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/history', methods=['GET'])
@login_required
def get_history(market_id: str) -> Response:
    args = {key: request.args.get(key, "")
            for key in ("before", "actor", "group", "vendor", "own", "since", "until", "day")}
    result, status_code = MarketsApi.get_history(market_id, authenticated_email(), args)
    return jsonify(result), status_code


@app.route('/markets/<market_id>/placements/swap', methods=['POST'])
@login_required
def swap_placements(market_id: str) -> Response:
    data = json_object(required=False)
    emails = data.get("emails")
    if not isinstance(emails, list):
        emails = []
    result, status_code = PlacementsApi.swap_placements(
        market_id,
        str(data.get("date") or ""),
        str(emails[0]) if len(emails) > 0 else "",
        str(emails[1]) if len(emails) > 1 else "",
        authenticated_email(),
        while_here=data.get("whileHere") is True,
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/placements', methods=['DELETE'])
@login_required
def remove_placement(market_id: str) -> Response:
    data = json_object(required=False)
    result, status_code = PlacementsApi.remove_placement(
        market_id,
        str(data.get("email") or ""),
        str(data.get("date") or ""),
        authenticated_email(),
        deduct_owed=data.get("deductOwed") is True,
        while_here=data.get("whileHere") is True,
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/assignment-statistics', methods=['GET'])
@login_required
def get_assignment_statistics(market_id: str) -> Response:
    result, status_code = MarketsApi.get_assignment_statistics(market_id, authenticated_email())
    return jsonify(result), status_code


@app.route('/markets/<market_id>/assignment-csv', methods=['GET'])
@login_required
def get_assignment_csv(market_id: str) -> Response:
    result, status_code = MarketsApi.get_assignment_csv(market_id, authenticated_email())
    if status_code == 200:
        from flask import make_response
        response = make_response(result["csv_content"])
        response.headers['Content-Type'] = 'text/csv; charset=utf-8'
        response.headers['Content-Disposition'] = f'attachment; filename="{result["filename"]}"'
        return response
    return jsonify(result), status_code


@app.route('/markets/<market_id>/vendor-export', methods=['POST'])
@login_required
def export_vendors(market_id: str) -> Response:
    content, filename = VendorExportApi.export(
        market_id, json_object(required=True), authenticated_email())
    response = make_response(content)
    response.headers['Content-Type'] = 'text/csv; charset=utf-8'
    response.headers['Content-Disposition'] = f'attachment; filename="{filename}"'
    return response


@app.route('/markets/<market_id>/vendor-export/preview', methods=['POST'])
@login_required
def preview_vendor_export(market_id: str) -> Response:
    result, status_code = VendorExportApi.preview(
        market_id, json_object(required=True), authenticated_email())
    return jsonify(result), status_code


@app.route('/markets/<market_id>/tables', methods=['GET'])
@login_required
def get_market_tables(market_id: str) -> Response:
    result, status_code = MarketsApi.get_market_tables(market_id, authenticated_email())
    return jsonify(result), status_code


@app.route('/public/markets/<market_slug>/vendor/check-in', methods=['POST'])
def vendor_check_in(market_slug: str) -> Response:
    return VendorCheckInApi.check_in(market_slug)


@app.route('/public/markets/<market_slug>/vendor/check-in', methods=['DELETE'])
def vendor_undo_check_in(market_slug: str) -> Response:
    return VendorCheckInApi.undo_check_in(market_slug)


@app.route('/public/markets/<market_slug>/vendor/check-out', methods=['POST'])
def vendor_check_out(market_slug: str) -> Response:
    return VendorCheckInApi.check_out(market_slug)


@app.route('/public/markets/<market_slug>/vendor/check-out', methods=['DELETE'])
def vendor_undo_check_out(market_slug: str) -> Response:
    return VendorCheckInApi.undo_check_out(market_slug)


@app.route('/public/markets/<market_slug>/applicant-login/request-code', methods=['POST'])
def applicant_login_request_code(market_slug: str) -> Response:
    result, status_code = ApplicantAuthApi.request_login_code(market_slug)
    return result, status_code


@app.route('/public/markets/<market_slug>/applicant-login/verify-code', methods=['POST'])
def applicant_login_verify_code(market_slug: str) -> Response:
    result, status_code = ApplicantAuthApi.verify_login_code(market_slug)
    return result, status_code


@app.route('/public/markets/<market_slug>/applicant-login/resume', methods=['POST'])
def applicant_login_resume(market_slug: str) -> Response:
    result, status_code = ApplicantAuthApi.resume_sign_in(market_slug)
    return result, status_code


@app.route('/public/markets/<market_slug>/applicant-login/sign-out', methods=['POST'])
def applicant_login_sign_out(market_slug: str) -> Response:
    result, status_code = ApplicantAuthApi.sign_out(market_slug)
    return result, status_code


@app.route('/public/markets/<market_slug>/vendor-page', methods=['GET'])
def public_get_vendor_page(market_slug: str) -> Response:
    result, status_code = ApplicantsApi.get_vendor_page(market_slug)
    return jsonify(result), status_code


@app.route('/public/markets/<market_slug>/logo', methods=['GET'])
def public_get_logo(market_slug: str) -> Response:
    found = ApplicantsApi.public_logo(market_slug)
    if found is None:
        return jsonify({"error": ApplicantsApi.MARKET_NOT_FOUND}), 404
    return found


@app.route('/public/markets/<market_slug>/map', methods=['GET'])
def public_get_map(market_slug: str) -> Response:
    answer = PublicMapApi.public_map(market_slug)
    if answer is None:
        return jsonify({"error": ApplicantsApi.MARKET_NOT_FOUND}), 404
    response = jsonify(answer)
    response.headers["Cache-Control"] = PublicMapApi.MAP_CACHE_CONTROL
    return response, 200


@app.route('/public/markets/<market_slug>/map/image/<location_id>', methods=['GET'])
def public_get_map_image(market_slug: str, location_id: str) -> Response:
    found = PublicMapApi.public_map_image(market_slug, location_id)
    if found is None:
        return jsonify({"error": ApplicantsApi.MARKET_NOT_FOUND}), 404
    data, mimetype = found
    response = make_response(data)
    response.headers["Content-Type"] = mimetype
    response.headers["Cache-Control"] = PublicMapApi.IMAGE_CACHE_CONTROL
    return response, 200


@app.route('/public/markets/<market_slug>/application-form', methods=['GET'])
def public_get_application_form(market_slug: str) -> Response:
    result, status_code = ApplicantsApi.get_public_application_form(market_slug)
    return jsonify(result), status_code


@app.route('/public/markets/<market_slug>/applicant/application', methods=['GET'])
def public_get_applicant_application(market_slug: str) -> Response:
    token_payload = ApplicantsApi.authenticate_request(
        request.headers.get('Authorization')
    )
    if not token_payload:
        return jsonify({"error": "Authentication required. Your session may have expired. "
                                 "Please sign in again."}), 401

    result, status_code = ApplicantsApi.get_applicant_application(
        market_slug, token_payload,
    )
    return jsonify(result), status_code


@app.route('/public/markets/<market_slug>/applicant/application', methods=['PUT'])
def public_save_applicant_application(market_slug: str) -> Response:
    token_payload = ApplicantsApi.authenticate_request(
        request.headers.get('Authorization')
    )
    if not token_payload:
        return jsonify({"error": "Authentication required. Your session may have expired. "
                                 "Please sign in again."}), 401

    data = json_object(required=True)
    form_data = data.get('formData') or data.get('form_data') or {}
    result, status_code = ApplicantsApi.save_applicant_application(
        market_slug, token_payload, form_data,
        data.get('formVersion'),
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications', methods=['GET'])
@login_required
def list_market_applications(market_id: str) -> Response:
    requesting_user = authenticated_email()

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400

    refused = Actions.refusal(Actions.READ, requesting_user, context.market, context.organization)
    if refused:
        return jsonify({"error": refused}), 403

    result, status_code = ApplicantsApi.list_market_applications(
        market_id, ReviewTeam.review_view(context.market, context.organization))
    return jsonify(result), status_code


@app.route('/markets/<market_id>/stats', methods=['GET'])
@login_required
def get_market_stats(market_id: str) -> Response:
    requesting_user = authenticated_email()

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400

    refused = Actions.refusal(Actions.READ, requesting_user, context.market, context.organization)
    if refused:
        return jsonify({"error": refused}), 403

    return jsonify(MarketStats.stats_for_market(context.market)), 200


class Reviewer(NamedTuple):
    person: MarketPerson
    context: MarketsApi.MarketContext
    giving: Actions.Asked


def _reviewer_on(market_id: str):
    requesting_user = authenticated_email()
    context = MarketsApi.load_market_context(market_id)
    if context is None or context.market is None:
        return None, (jsonify({"error": "Market not found"}), 404)
    giving = Actions.ask(
        Actions.GIVE_VERDICTS, requesting_user, context.market, context.organization)
    refusal = MarketsApi.verdict_refusal(giving, context.market)
    if refusal:
        return None, (jsonify({"error": refusal}), 403)
    user = UsersApi.get_user(requesting_user)
    person = MarketPerson(user_id=user.id if user else None, email=requesting_user)
    return Reviewer(person, context, giving), None


def _reviewing(reviewer: Reviewer) -> ApplicantsApi.Reviewing:
    changing = Actions.ask(
        Actions.CHANGE_VERDICTS, reviewer.person.email, reviewer.context.market,
        reviewer.context.organization)
    return ApplicantsApi.Reviewing(giving=reviewer.giving, changing=changing)


def _view(reviewer: Reviewer) -> ReviewTeam.ReviewView:
    return ReviewTeam.review_view(reviewer.context.market, reviewer.context.organization)


def _named_status(name: Any) -> Optional[ApplicationStatus]:
    return next((status for status in ApplicationStatus if status.value == name), None)


@app.route('/markets/<market_id>/applications/<application_id>/review', methods=['PUT'])
@login_required
def review_application(market_id: str, application_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    person, context = reviewer.person, reviewer.context
    data = json_object(required=True)
    status_raw = data.get('status') or data.get('statusRaw')
    if not status_raw:
        return jsonify({"error": "status is required"}), 400
    new_status = _named_status(status_raw)
    if new_status is None:
        return jsonify({"error": f"Invalid status: {status_raw}"}), 400
    owner = None
    if new_status is ApplicationStatus.NEEDS_FOLLOW_UP and data.get('ownerEmail'):
        owner = MarketsApi.follow_up_owner(
            context.market, context.organization, person, data['ownerEmail'])
    result, status_code = ApplicantsApi.review_application(
        market_id, application_id, new_status, by=person.as_giver(),
        reviewing=_reviewing(reviewer), view=_view(reviewer), owner=owner,
        seen=ApplicantsApi.seen_from(data.get('seen')),
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications/verdicts', methods=['POST'])
@login_required
def review_selection(market_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    data = json_object(required=False)
    new_status = _named_status(data.get('status'))
    if new_status is None:
        return jsonify({"error": f"Invalid status: {data.get('status')}"}), 400
    selection = data.get('applications')
    if not isinstance(selection, list) or not selection:
        return jsonify({"error": "Tick the applications to decide."}), 400
    ticked = [item if isinstance(item, dict) else {} for item in selection]
    result, status_code = ApplicantsApi.review_selection(
        market_id,
        [(str(item.get('id') or ''), ApplicantsApi.seen_from(item.get('seen'))) for item in ticked],
        new_status, by=reviewer.person.as_giver(), reviewing=_reviewing(reviewer))
    return jsonify(result), status_code


def _undo_asked(application_id: str, item: Dict[str, Any]) -> ApplicantsApi.UndoAsked:
    seen = ApplicantsApi.seen_from(item.get('seen'))
    if seen is None:
        raise BadRequestError("Say what the application was once your verdict was written.")
    return application_id, seen


def _owner_offered(context: MarketsApi.MarketContext,
                   person: MarketPerson) -> ApplicantsApi.OwnerOffered:
    def offered(email: str) -> bool:
        try:
            MarketsApi.follow_up_owner(context.market, context.organization, person, email)
        except BadRequestError:
            return False
        return True
    return offered


@app.route('/markets/<market_id>/applications/<application_id>/review/undo', methods=['POST'])
@login_required
def undo_review(market_id: str, application_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    asked = _undo_asked(application_id, json_object(required=True))
    result, status_code = ApplicantsApi.undo_verdict(
        reviewer.context.market, reviewer.context.organization, asked,
        by=reviewer.person.as_giver(),
        owner_offered=_owner_offered(reviewer.context, reviewer.person), giving=reviewer.giving,
        view=_view(reviewer))
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications/verdicts/undo', methods=['POST'])
@login_required
def undo_selection(market_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    data = json_object(required=False)
    selection = data.get('applications')
    if not isinstance(selection, list) or not selection:
        return jsonify({"error": "Name the verdicts to undo."}), 400
    asked = []
    for item in selection:
        item = item if isinstance(item, dict) else {}
        asked.append(_undo_asked(str(item.get('id') or ''), item))
    result, status_code = ApplicantsApi.undo_selection(
        reviewer.context.market, reviewer.context.organization, asked,
        by=reviewer.person.as_giver(),
        owner_offered=_owner_offered(reviewer.context, reviewer.person), giving=reviewer.giving)
    return jsonify(result), status_code


@app.route('/markets/<market_id>/review/next', methods=['POST'])
@login_required
def next_for_review(market_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    person, context = reviewer.person, reviewer.context
    data = json_object(required=False)
    dealt = ReviewTeam.deal_waiting(context.market, context.organization)
    doc = ApplicationsApi.claim_next_for_review(
        market_id, person, data.get('after'), bool(data.get('includeFollowUps')),
        want=data.get('want'), chosen=Actions.is_chosen(person.email, context.market),
        mine_only=data.get('mineOnly') is True)
    card = ApplicantsApi.organizer_view(doc, _view(reviewer)) if doc else None
    return jsonify({"application": card, "dealt": dealt}), 200


@app.route('/markets/<market_id>/applications/<application_id>/claim', methods=['PUT', 'DELETE'])
@login_required
def hold_for_review(market_id: str, application_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    person = reviewer.person
    doc = ApplicationsApi.find_application_by_id(application_id)
    if doc is None or doc.get("market_id") != market_id:
        return jsonify({"error": "Application not found for this market."}), 404
    if request.method == 'DELETE':
        ApplicationsApi.release_claim(application_id, person)
        return jsonify({"held": False}), 200
    return jsonify({"held": ApplicationsApi.renew_claim(application_id, person)}), 200


@app.route('/markets/<market_id>/applications/<application_id>/follow-up-owner', methods=['PUT'])
@login_required
def reassign_follow_up(market_id: str, application_id: str) -> Response:
    reviewer, refused = _reviewer_on(market_id)
    if refused:
        return refused
    data = json_object(required=False)
    owner = MarketsApi.follow_up_owner(
        reviewer.context.market, reviewer.context.organization, reviewer.person,
        data.get('ownerEmail'))
    result, status_code = ApplicantsApi.reassign_follow_up(
        reviewer.context.market, reviewer.context.organization, application_id, owner,
        reviewer.giving, _view(reviewer))
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications/<application_id>/answers', methods=['PUT'])
@login_required
def update_vendor_info(market_id: str, application_id: str) -> Response:
    data = json_object(required=True)
    requesting_user = authenticated_email()
    user = UsersApi.get_user(requesting_user)
    updater = MarketPerson(user_id=user.id if user else None, email=requesting_user)
    result, status_code = VendorInfoApi.update_vendor_info(
        market_id, application_id, data.get("answers"), updater)
    return jsonify(result), status_code


class ImportingMarket(NamedTuple):
    document: Dict[str, Any]
    organization: Optional[Organization]
    asked: Actions.Asked


def _importing_market_document(market_id: str, requesting_user: str):
    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return None, {"error": "Market not found"}, 404
    if context.market is None:
        return None, {"error": "Invalid market data"}, 400
    asked = Actions.ask(
        Actions.IMPORT_APPLICATIONS, requesting_user, context.market, context.organization)
    if asked.refused:
        return None, {"error": asked.refused}, 403
    archived = MarketsApi.archived_refusal(context.market)
    if archived:
        return None, {"error": archived}, 403

    market_doc = MarketsApi.markets_collection.find_one(live({"id": market_id}))
    if not market_doc:
        return None, {"error": "Market not found"}, 404
    return ImportingMarket(market_doc, context.organization, asked), None, 200


def _import_context(market_id: str, requesting_user: str):
    importing, error, status = _importing_market_document(market_id, requesting_user)
    if error:
        return None, error, status
    market_doc = importing.document

    refusal = CsvImport.import_refusal(market_doc)
    if refusal:
        return None, {"error": refusal, "phase": market_doc.get("phase")}, 409
    return importing, None, 200


@app.route('/csv-proposal/typesafe', methods=['GET'])
@login_required
def csv_proposal_typesafe() -> Response:
    return jsonify({"configured": bool(TypeSafe.configured_key())}), 200


@app.route('/markets/<market_id>/csv-proposal', methods=['POST'])
@login_required
def propose_from_csv(market_id: str) -> Response:
    importing, error, status_code = _importing_market_document(
        market_id, authenticated_email())
    if error:
        return jsonify(error), status_code

    data = json_object(required=False)
    if not isinstance(data.get('csvContent'), str):
        return jsonify({"error": "csvContent is required"}), 400

    result, status_code = CsvProposal.propose(importing.document, data['csvContent'])
    return jsonify(result), status_code


@app.route('/markets/<market_id>/csv-proposal/confirm', methods=['POST'])
@login_required
def confirm_csv_proposal(market_id: str) -> Response:
    importing, error, status_code = _importing_market_document(
        market_id, authenticated_email())
    if error:
        return jsonify(error), status_code

    data = json_object(required=True)
    result, status_code = CsvStart.confirm(
        importing.document, data, importing.asked, importing.organization)
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications/import/inspect', methods=['POST'])
@login_required
def inspect_application_import(market_id: str) -> Response:
    importing, error, status_code = _import_context(
        market_id, authenticated_email(),
    )
    if error:
        return jsonify(error), status_code

    data = json_object(required=False)
    if not isinstance(data.get('csvContent'), str):
        return jsonify({"error": "csvContent is required"}), 400

    result, status_code = CsvImport.inspect(importing.document, data['csvContent'])
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications/import/preview', methods=['POST'])
@login_required
def preview_application_import(market_id: str) -> Response:
    importing, error, status_code = _import_context(
        market_id, authenticated_email(),
    )
    if error:
        return jsonify(error), status_code

    data = json_object(required=False)
    if not isinstance(data.get('csvContent'), str):
        return jsonify({"error": "csvContent is required"}), 400
    mapping = data.get('mapping')
    if not isinstance(mapping, dict):
        return jsonify({"error": "mapping is required"}), 400
    resolutions = data.get('resolutions')
    if resolutions is not None and not isinstance(resolutions, dict):
        return jsonify({"error": "resolutions must be an object"}), 400

    result, status_code = CsvImport.preview_values(
        importing.document, data['csvContent'], mapping, resolutions, by=authenticated_email(),
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications/import', methods=['POST'])
@login_required
def import_applications(market_id: str) -> Response:
    importing, error, status_code = _import_context(
        market_id, authenticated_email(),
    )
    if error:
        return jsonify(error), status_code

    data = json_object(required=False)
    if not isinstance(data.get('csvContent'), str):
        return jsonify({"error": "csvContent is required"}), 400
    mapping = data.get('mapping')
    if not isinstance(mapping, dict):
        return jsonify({"error": "mapping is required"}), 400

    resolutions = data.get('resolutions')
    if resolutions is not None and not isinstance(resolutions, dict):
        return jsonify({"error": "resolutions must be an object"}), 400

    result, status_code = CsvImport.import_applications(
        MarketsApi.markets_collection, importing.document, data['csvContent'], mapping,
        resolutions, by=importing.asked.actor,
    )
    if status_code == 200:
        importing.asked.record(
            kind=History.IMPORTED, detail=lambda: CsvImport.import_counts(result))
        context = MarketsApi.load_market_context(market_id)
        if context is not None and context.market is not None:
            ReviewTeam.deal_arrivals(context.market)
        MarketDeletion.kept_only_while_live(MarketsApi.markets_collection, market_id)
    return jsonify(result), status_code


@app.route('/markets/<market_id>/publish-results', methods=['POST'])
@login_required
def publish_market_results(market_id: str) -> Response:
    requesting_user = authenticated_email()

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400

    asked = Actions.ask(
        Actions.PUBLISH_RESULTS, requesting_user, context.market, context.organization)
    if asked.refused:
        return jsonify({"error": asked.refused}), 403
    refusal = MarketsApi.archived_refusal(context.market)
    if refusal:
        return jsonify({"error": refusal}), 403

    result, status_code = ApplicantsApi.publish_results(market_id, asked)
    return jsonify(result), status_code


@app.route('/markets/<market_id>/applications-stopped', methods=['POST'])
@login_required
def set_applications_stopped(market_id: str) -> Response:
    data = json_object(required=True)
    stopped = data.get("stopped")
    if not isinstance(stopped, bool):
        return jsonify({"error": "stopped must be true or false"}), 400

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400
    requesting_user = authenticated_email()
    asked = Actions.ask(
        Actions.STOP_APPLICATIONS, requesting_user, context.market, context.organization)
    if asked.refused:
        return jsonify({"error": asked.refused}), 403
    archived = MarketsApi.archived_refusal(context.market)
    if archived:
        return jsonify({"error": archived}), 403

    result, status_code = ApplicantsApi.set_applications_stopped(market_id, stopped, asked)
    return jsonify(convert_keys_to_camel_case(result)), status_code


@app.route('/markets/<market_id>/attendance', methods=['GET'])
@login_required
def get_market_attendance(market_id: str) -> Response:
    requesting_user = authenticated_email()

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400

    refused = Actions.refusal(Actions.READ, requesting_user, context.market, context.organization)
    if refused:
        return jsonify({"error": refused}), 403

    market_doc = AttendanceApi.markets_collection.find_one(live({"id": market_id}))
    if not market_doc:
        return jsonify({"error": "Market not found"}), 404
    return jsonify(AttendanceApi.attendance_roster(market_doc)), 200


def _door_write(market_id: str, write) -> Response:
    data = json_object(required=False)
    result, status_code = write(
        market_id,
        string_field(data, "vendorEmail") or "",
        string_field(data, "date") or "",
        authenticated_email(),
    )
    return jsonify(result), status_code


@app.route('/markets/<market_id>/attendance', methods=['POST'])
@login_required
def organizer_check_in(market_id: str) -> Response:
    return _door_write(market_id, DoorApi.check_in)


@app.route('/markets/<market_id>/attendance', methods=['DELETE'])
@login_required
def organizer_undo_check_in(market_id: str) -> Response:
    return _door_write(market_id, DoorApi.undo_check_in)


@app.route('/markets/<market_id>/attendance/check-out', methods=['POST'])
@login_required
def organizer_check_out(market_id: str) -> Response:
    return _door_write(market_id, DoorApi.check_out)


@app.route('/markets/<market_id>/attendance/check-out', methods=['DELETE'])
@login_required
def organizer_undo_check_out(market_id: str) -> Response:
    return _door_write(market_id, DoorApi.undo_check_out)


@app.route('/markets/<market_id>/door-code', methods=['GET'])
@login_required
def get_door_code(market_id: str) -> Response:
    return jsonify(DoorApi.door_code(market_id, authenticated_email())), 200


@app.route('/markets/<market_id>/door-code', methods=['POST'])
@login_required
def make_door_code(market_id: str) -> Response:
    result, status_code = DoorApi.make_door_code(market_id, authenticated_email())
    return jsonify(result), status_code


@app.route('/markets/<market_id>/self-check-in', methods=['PUT'])
@login_required
def set_self_check_in(market_id: str) -> Response:
    result, status_code = DoorApi.set_self_check_in(
        market_id, json_object(required=False), authenticated_email())
    return jsonify(result), status_code

