"""Map raw JobDiva JSON records into model-column dictionaries.

Field aliases follow JobDiva's UPPERCASE response keys (confirmed against the
OpenJobsList / JobDetail response shapes). Lookups are multi-key and
case-insensitive via ``get_ci`` so minor naming differences between the USA and
INDIA environments don't break ingestion. The full raw record is always kept in
``raw_payload_json`` so nothing is lost if a field is renamed or added upstream.

NOTE: the activity (submittal/interview/hire) field aliases are best-effort and
should be confirmed with a live probe; the raw payload safeguards us until then.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.services.jobdiva.regions import Region
from app.services.jobdiva.utils import (
    get_ci,
    to_bool,
    to_datetime,
    to_decimal,
    to_int,
    to_str,
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def map_open_job(raw: dict[str, Any], region: Region) -> dict[str, Any]:
    """Map a /bi/OpenJobsList record to jobdiva_jobs columns."""
    return {
        "job_id": to_str(get_ci(raw, "JOBID", "JOB_ID", "ID")),
        "region": region.value,
        "jobdiva_no": to_str(get_ci(raw, "JOBDIVANO")),
        "optional_reference_no": to_str(get_ci(raw, "OPTIONALREFERENCENO", "REFNO")),
        "division_id": to_str(get_ci(raw, "DIVISIONID")),
        "division_name": to_str(get_ci(raw, "DIVISIONNAME", "DIVISION")),
        "company_id": to_str(get_ci(raw, "COMPANYID", "CUSTOMERID")),
        "company_name": to_str(get_ci(raw, "COMPANYNAME")),
        "primary_recruiter_id": to_str(get_ci(raw, "PRIMARYRECRUITERID")),
        "primary_sales_id": to_str(get_ci(raw, "PRIMARYSALESID")),
        "primary_owner_id": to_str(get_ci(raw, "PRIMARYOWNERID")),
        "contact_id": to_str(get_ci(raw, "CONTACTID")),
        "contact_name": to_str(get_ci(raw, "CONTACTNAME")),
        "issue_date": to_datetime(get_ci(raw, "ISSUEDATE", "DATEISSUED")),
        "date_updated": to_datetime(get_ci(raw, "DATEUPDATED")),
        "start_date": to_datetime(get_ci(raw, "STARTDATE")),
        "end_date": to_datetime(get_ci(raw, "ENDDATE")),
        "submittal_due": to_datetime(get_ci(raw, "SUBMITTAL_DUE", "SUBMITTALDUE")),
        "position_type": to_str(get_ci(raw, "POSITIONTYPE")),
        "job_status": to_str(get_ci(raw, "JOBSTATUS")),
        "title": to_str(get_ci(raw, "TITLE", "JOBTITLE")),
        "openings": to_int(get_ci(raw, "OPENINGS", "POSITIONS")),
        "fills": to_int(get_ci(raw, "FILLS")),
        "max_allowed_submittals": to_int(get_ci(raw, "MAXALLOWEDSUBMITTALS")),
        "city": to_str(get_ci(raw, "CITY")),
        "state": to_str(get_ci(raw, "STATE")),
        "zipcode": to_str(get_ci(raw, "ZIPCODE")),
        "country": to_str(get_ci(raw, "COUNTRY", "REQUIRED_COUNTRY", "POSTING_COUNTRY")),
        "onsite_flexibility": to_str(get_ci(raw, "ONSITE_FLEXIBILITY")),
        "remote_percentage": to_str(get_ci(raw, "REMOTE_PERCENTAGE")),
        "bill_rate_min": to_decimal(get_ci(raw, "BILLRATEMIN")),
        "bill_rate_max": to_decimal(get_ci(raw, "BILLRATEMAX")),
        "bill_frequency": to_str(get_ci(raw, "BILLFREQUENCY", "BILLRATEPER")),
        "pay_rate_min": to_decimal(get_ci(raw, "PAYRATEMIN")),
        "pay_rate_max": to_decimal(get_ci(raw, "PAYRATEMAX")),
        "pay_frequency": to_str(get_ci(raw, "PAYFREQUENCY", "PAYRATEPER")),
        "currency": to_str(get_ci(raw, "CURRENCY")),
        "priority": to_str(get_ci(raw, "PRIORITY")),
        "raw_payload_json": raw,
        "sync_status": "synced",
        "last_synced_at": _now(),
    }


def map_job_detail(raw: dict[str, Any]) -> dict[str, Any]:
    """Map a /bi/JobDetail record to the detail columns of jobdiva_jobs."""
    return {
        "job_description": to_str(get_ci(raw, "JOBDESCRIPTION", "POSTINGDESCRIPTION")),
        "skills": to_str(get_ci(raw, "SKILLS")),
        "remarks": to_str(get_ci(raw, "REMARKS")),
        "submittal_instruction": to_str(get_ci(raw, "SUBMITTALINSTRUCTION")),
        "submittal_due": to_datetime(get_ci(raw, "SUBMITTAL_DUE", "SUBMITTALDUE")),
        # COUNTRY is only present in JobDetail, not OpenJobsList.
        "country": to_str(get_ci(raw, "COUNTRY", "REQUIRED_COUNTRY", "POSTING_COUNTRY")),
        "detail_synced_at": _now(),
    }


def map_activity(raw: dict[str, Any], region: Region) -> dict[str, Any]:
    """Map a submittal/interview/hire activity record to jobdiva_activities.

    Captures the full recruitment lifecycle. Field aliases confirmed against
    live USA + INDIA probe data; raw_payload_json preserves the full record.
    """
    # JobDiva sends candidate name as separate first/last fields on activities.
    first = to_str(get_ci(raw, "CANDIDATEFIRSTNAME", "FIRSTNAME"))
    last = to_str(get_ci(raw, "CANDIDATELASTNAME", "LASTNAME"))
    candidate_name = (
        " ".join(p for p in (first, last) if p)
        or to_str(get_ci(raw, "CANDIDATENAME", "CANDIDATE_NAME", "NAME"))
    )

    return {
        # Identity / job link
        "activity_id": to_str(get_ci(raw, "ACTIVITYID", "ACTIVITY_ID", "ID")),
        "region": region.value,
        "candidate_id": to_str(get_ci(raw, "CANDIDATEID", "CANDIDATE_ID")),
        "job_id": to_str(get_ci(raw, "JOBID", "JOB_ID")),
        "job_reference_number": to_str(get_ci(raw, "JOBREFERENCENUMBER")),
        "job_title": to_str(get_ci(raw, "JOBTITLE")),
        # Candidate
        "candidate_first_name": first,
        "candidate_last_name": last,
        "candidate_email": to_str(get_ci(raw, "CANDIDATEEMAIL")),
        "candidate_name": candidate_name,
        # Company / contact / division
        "company_id": to_str(get_ci(raw, "COMPANYID")),
        "company_name": to_str(get_ci(raw, "COMPANYNAME")),
        "contact_id": to_str(get_ci(raw, "CONTACTID")),
        "contact_first_name": to_str(get_ci(raw, "CONTACTFIRSTNAME")),
        "contact_last_name": to_str(get_ci(raw, "CONTACTLASTNAME")),
        "division": to_str(get_ci(raw, "DIVISION")),
        # People
        "primary_recruiter_id": to_str(get_ci(raw, "PRIMARYRECRUITERID")),
        "primary_recruiter_name": to_str(get_ci(raw, "PRIMARYRECRUITERNAME")),
        "primary_sales_id": to_str(get_ci(raw, "PRIMARYSALESID")),
        "primary_sales_first_name": to_str(get_ci(raw, "PRIMARYSALESFIRSTNAME")),
        "primary_sales_last_name": to_str(get_ci(raw, "PRIMARYSALESLASTNAME")),
        "user_id": to_str(get_ci(raw, "USERID")),
        "user_first_name": to_str(get_ci(raw, "USERFIRSTNAME")),
        "user_last_name": to_str(get_ci(raw, "USERLASTNAME")),
        "updated_by_user_id": to_str(get_ci(raw, "UPDATEDBY_USERID")),
        # Submittal
        "submittal_date": to_datetime(get_ci(raw, "SUBMITTALDATE")),
        "internal_submittal_flag": to_bool(get_ci(raw, "INTERNALSUBMITTALFLAG")),
        "external_submittal_flag": to_bool(get_ci(raw, "EXTERNALSUBMITTALFLAG")),
        # Reject
        "reject_flag": to_bool(get_ci(raw, "REJECTFLAG")),
        "reject_reason": to_str(get_ci(raw, "REJECTREASON")),
        "internal_reject_date": to_datetime(get_ci(raw, "INTERNALREJECTDATE")),
        "external_reject_date": to_datetime(get_ci(raw, "EXTERNALREJECTDATE")),
        # Interview
        "interview_flag": to_bool(get_ci(raw, "INTERVIEWFLAG")),
        "interview_date": to_datetime(get_ci(raw, "INTERVIEWDATE")),
        "interview_schedule_date": to_datetime(get_ci(raw, "INTERVIEWSCHEDULEDATE")),
        "interview_timezone_id": to_str(get_ci(raw, "INTERVIEW_TIMEZONEID")),
        "interview_type": to_str(get_ci(raw, "INTERVIEW_TYPE")),
        # Hire / start / placement
        "hire_flag": to_bool(get_ci(raw, "HIREFLAG")),
        "hire_history": to_str(get_ci(raw, "HIRE_HISTORY")),
        "placement_date": to_datetime(get_ci(raw, "PLACEMENTDATE")),
        "start_date": to_datetime(get_ci(raw, "STARTDATE")),
        "end_date": to_datetime(get_ci(raw, "ENDDATE")),
        "start_status": to_str(get_ci(raw, "START_STATUS")),
        # Termination
        "termination_date": to_datetime(get_ci(raw, "TERMINATIONDATE")),
        "termination_reason": to_str(get_ci(raw, "TERMINATIONREASON")),
        "termination_note": to_str(get_ci(raw, "TERMINATION_NOTE")),
        # Status / performance
        "vms_status": to_str(get_ci(raw, "VMS_STATUS")),
        "performance_code": to_str(get_ci(raw, "PERFORMANCECODE")),
        # Financial
        "quoted_bill_rate": to_decimal(get_ci(raw, "QUOTEDBILLRATE")),
        "agreed_bill_rate": to_decimal(get_ci(raw, "AGREEDBILLRATE")),
        "agreed_pay_rate": to_decimal(get_ci(raw, "AGREEDPAYRATE")),
        "agreed_on": to_datetime(get_ci(raw, "AGREED_ON")),
        "bill_frequency": to_str(get_ci(raw, "BILLFREQUENCY")),
        "pay_frequency": to_str(get_ci(raw, "PAYFREQUENCY")),
        "bill_rate_currency": to_str(get_ci(raw, "BILLRATECURRENCY")),
        "currency": to_str(get_ci(raw, "CURRENCY")),
        "corp_to_corp": to_bool(get_ci(raw, "CORPTOCORP")),
        "fee": to_decimal(get_ci(raw, "FEE")),
        "fee_percent": to_decimal(get_ci(raw, "FEE_PERCENT")),
        "fee_type": to_str(get_ci(raw, "FEE_TYPE")),
        # JobDiva-side timestamps
        "date_created": to_datetime(get_ci(raw, "DATECREATED")),
        "date_updated": to_datetime(get_ci(raw, "DATEUPDATED")),
        "date_user_field_updated": to_datetime(get_ci(raw, "DATEUSERFIELDUPDATED")),
        # Raw + bookkeeping
        "raw_payload_json": raw,
        "last_synced_at": _now(),
    }
