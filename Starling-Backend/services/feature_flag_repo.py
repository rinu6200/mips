from services.dynamodb_crud_template import DynamoCrudTemplateRepo
from config.settings import settings

class FeatureFlagRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_ACCESS_FLAG_TABLE",
            table_default_name=settings.DYNAMODB_ACCESS_FLAG_TABLE
        )

    def build_key(self, feature: str, env: str):
        return {
            "feature": feature,
            "env": env
        }