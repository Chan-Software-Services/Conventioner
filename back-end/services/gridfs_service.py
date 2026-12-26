from typing import List, Optional

from bson import ObjectId
from bson.errors import InvalidId
from gridfs import GridFS
from gridfs.errors import NoFile

from db_config import get_database

_db = get_database()
_fs = GridFS(_db, collection="floorplan_images")


def upload_image(image_data: bytes, filename: str, market_id: str) -> str:
    file_id = _fs.put(image_data, filename=filename, metadata={"marketId": market_id})
    return str(file_id)


def get_image_market_id(gridfs_id: str) -> Optional[str]:
    try:
        oid = ObjectId(gridfs_id)
    except (InvalidId, TypeError):
        return None

    grid_out = _fs.find_one({"_id": oid})
    if grid_out is None:
        return None
    market_id = (grid_out.metadata or {}).get("marketId")
    return market_id if isinstance(market_id, str) and market_id else None


def get_image(gridfs_id: str) -> Optional[bytes]:
    try:
        oid = ObjectId(gridfs_id)
    except InvalidId:
        return None

    try:
        grid_out = _fs.get(oid)
        return grid_out.read()
    except NoFile:
        return None


def delete_image(gridfs_id: str) -> bool:
    try:
        oid = ObjectId(gridfs_id)
    except InvalidId:
        return False

    try:
        _fs.delete(oid)
        return True
    except NoFile:
        return False


def bytes_held_for_markets(market_ids: List[str]) -> int:
    if not market_ids:
        return 0
    return sum(
        grid_out.length for grid_out in _fs.find({"metadata.marketId": {"$in": list(market_ids)}}))


def delete_images_for_market(market_id: str) -> int:
    deleted = 0
    for grid_out in _fs.find({"metadata.marketId": market_id}):
        _fs.delete(grid_out._id)
        deleted += 1
    return deleted
