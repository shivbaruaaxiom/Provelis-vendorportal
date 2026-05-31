from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import InternalUserRole, VendorUserRole


class LoginRequest(BaseModel):
    email: str
    password: str


class InternalLoginRequest(LoginRequest):
    pass


class InternalUserProfile(BaseModel):
    internal_user_id: UUID
    email: str
    full_name: str
    role: InternalUserRole


class VendorUserProfile(BaseModel):
    user_id: UUID
    vendor_id: UUID
    email: str
    full_name: str
    role: VendorUserRole
    vendor_name: str


class InternalLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: InternalUserProfile


class AuthenticatedUserProfile(BaseModel):
    user_type: Literal["internal", "vendor"]
    portal_role: Literal["axiom", "vendor"]
    email: str
    full_name: str
    role: str
    organization: str
    title: str
    internal_user_id: UUID | None = None
    vendor_user_id: UUID | None = None
    vendor_id: UUID | None = None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: AuthenticatedUserProfile


class VendorSetupContextResponse(BaseModel):
    email: str
    full_name: str
    vendor_name: str
    role: str


class VendorSetupCompleteRequest(BaseModel):
    token: str = Field(min_length=20)
    password: str = Field(min_length=8, max_length=255)


class ForgotPasswordRequest(BaseModel):
    email: str


class ForgotPasswordResponse(BaseModel):
    email: str
    expires_in: int
    delivery_channel: Literal["email"] = "email"
    detail: str


class ForgotPasswordVerifyRequest(BaseModel):
    email: str
    otp: str = Field(min_length=5, max_length=6)


class ForgotPasswordVerifyResponse(BaseModel):
    reset_token: str
    expires_in: int
    detail: str


class ForgotPasswordCompleteRequest(BaseModel):
    reset_token: str = Field(min_length=20)
    password: str = Field(min_length=8, max_length=255)
