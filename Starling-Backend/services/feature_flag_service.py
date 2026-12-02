
from .feature_flag_repo import FeatureFlagRepo


class FeatureFlagService:

    def __init__(self):
        self.repo = FeatureFlagRepo()

    def get_all_flags(self):
        data = self.repo.scan_all()
        return {
           "message":"success",
           "result":data 
        }

    def get_flag(self, feature: str, env: str):
        key = self.repo.build_key(feature, env)
        data = self.repo.get_item(key)
        return {
            "message":"success",
            "result":data 
        }

    def create_flag(self, feature: str, env: str, status: int):

        item = {
            "feature": feature,
            "env": env,
            "status": status,
            "createdAt": self.repo.now_iso(),
            "lastUpdated": self.repo.now_iso()
        }

        data = self.repo.create_item(
            item,
            condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)"
        )
        return {
            "message":"success",
            "result":data 
        }

    def update_flag(self, feature: str, env: str, status: int):
        key = self.repo.build_key(feature, env)

        # 1. check existence first
        existing = self.repo.get_item(key)

        if not existing:
            raise ValueError(
                f"Feature flag not found for feature={feature}, env={env}"
            )

        # 2. update only if exists
        updates = {
            "status": status,
            "lastUpdated": self.repo.now_iso()
        }

        data = self.repo.update_item(
            key=key,
            updates=updates
        )

        return {
            "message": "updated successfully",
            "result": data
        }