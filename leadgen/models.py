"""The search brief, and the base class for every answer a subagent returns."""

from pydantic import BaseModel, ConfigDict, Field, model_validator

COUNTRY_ALIASES = {"USA": "US", "U.S.": "US", "U.S.A.": "US", "UNITED STATES": "US",
                   "UNITED STATES OF AMERICA": "US", "UK": "GB", "UNITED KINGDOM": "GB"}


def country_code(value: str | None) -> str | None:
    if not value or not value.strip():
        return None
    value = value.strip().upper()
    return COUNTRY_ALIASES.get(value, value)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Brief(Strict):
    country: str = Field("US", pattern=r"^[A-Z]{2}$")
    sector: str = Field("marketing agencies", min_length=3, max_length=80)
    size_min: int = Field(20, ge=1)
    size_max: int = Field(200, le=100_000)
    target_count: int = Field(10, ge=1, le=100)
    signal_focus: str = Field("recent hiring in project delivery", min_length=3, max_length=200)
    max_pages_per_agency: int = Field(4, ge=1, le=10)
    max_usd: float = Field(5.0, gt=0, le=100)
    source: str = Field("sample", pattern=r"^[a-z_]+$")  # checked against the registry in sources.py

    @model_validator(mode="after")
    def sizes(self):
        if self.size_min > self.size_max:
            raise ValueError("The smallest team size must not exceed the largest.")
        return self


